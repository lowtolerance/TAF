import {addAbortListener} from 'node:events';
import {isPromise,isProxy} from 'node:util/types';
import {createSettings,memorySettings} from '../services/settings.js';
import {encodeJSON} from '../services/json.js';

const name = value=>typeof value==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);
const stored = service=>service==='preferences' || service==='data';
const bounds = {
  storageBytes:[16384,32,1048576],maxBytes:[16384,1,1048576],maxCalls:[1024,1,1000000],
  maxPending:[8,1,1024],maxPendingTotal:[256,1,65536],timeoutMs:[5000,1,3600000],
};

function requireValid(ok) {
  if (!ok) throw TypeError('Invalid resource configuration');
}

export function fields(value,allowed) {
  requireValid(value && typeof value==='object' && !isProxy(value) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value,key);
    requireValid(allowed.includes(key) && field.enumerable && Object.hasOwn(field,'value'));
    result[key] = field.value;
  }
  return result;
}

function limitsOf(input) {
  const limits = fields(input,Object.keys(bounds));
  for (const [key,[initial,min,max]] of Object.entries(bounds)) {
    if (!Object.hasOwn(limits,key)) limits[key] = initial;
    requireValid(Number.isSafeInteger(limits[key]) && limits[key]>=min && limits[key]<=max);
  }
  return limits;
}

// Retain only explicitly registered callbacks. A package can choose a named
// operation but cannot supply a provider, credentials or a host capability.
function handlersOf(input) {
  requireValid(!isProxy(input) && Array.isArray(input) && input.length<=256 &&
    Reflect.ownKeys(input).length===input.length+1);
  const handlers = new Map();
  for (let i=0;i<input.length;i++) {
    const item = Object.getOwnPropertyDescriptor(input,i)?.value;
    const {service,operation,handle} = fields(item,['service','operation','handle']);
    requireValid(name(service) && !stored(service) && name(operation) && typeof handle==='function');
    if (!handlers.has(service)) handlers.set(service,new Map());
    requireValid(!handlers.get(service).has(operation));
    handlers.get(service).set(operation,handle);
  }
  return handlers;
}

export function copy(value,limit) {
  return JSON.parse(encodeJSON(value,limit,item=>{
    // Neither proxies nor arrays with inherited serialization hooks cross
    // the boundary. The shared encoder also rejects accessors and sparse arrays.
    if (isProxy(item) || (Array.isArray(item) && Object.getPrototypeOf(item)!==Array.prototype))
      throw TypeError('Expected plain data');
  }));
}

export function createResources(options={}) {
  const {adapter=memorySettings(),operations=[],limits={}} = fields(options,['adapter','operations','limits']);
  requireValid(adapter && typeof adapter.load==='function' && typeof adapter.save==='function');
  const {storageBytes,maxBytes,maxCalls,maxPending,maxPendingTotal,timeoutMs} = limitsOf(limits);
  const handlers = handlersOf(operations);
  const supports = service=>stored(service) || handlers.has(service);
  let outstanding = 0;

  function invocation({tenant,user,app,generation,signal},grants,check,deny) {
    requireValid(signal instanceof AbortSignal && !signal.aborted && Array.isArray(grants) &&
      typeof check==='function' && typeof deny==='function');
    const scope = {tenant,user,app,generation};
    const services = Object.create(null);
    let calls = 0, pending = 0;

    function live(service,operation,phase) {
      if (signal.aborted) deny(service,operation,'REVOKED');
      if (phase) check(service,operation,phase);
      else check(service,operation);
      if (signal.aborted) deny(service,operation,'REVOKED');
    }

    function charge(service,operation) {
      if (calls>=maxCalls) deny(service,operation,'CALL_LIMIT');
      calls++;
    }

    function enter(service,operation) {
      charge(service,operation);
      live(service,operation);
    }

    function storage(service) {
      // Preserve the adapter's existing scope key and compare-and-swap. Check
      // again after user code runs, immediately before committing its result.
      const refused = Symbol();
      let denial;
      const scoped = createSettings({maxBytes:storageBytes,adapter:{
        load(key) {
          const value = adapter.load(key);
          if (value!==undefined && (typeof value!=='string' || value.length>storageBytes ||
              Buffer.byteLength(value)>storageBytes)) throw RangeError();
          return value;
        },
        save(key,before,value) {
          try { live(service,'update','commit'); }
          catch (error) {
            // Propagate the host's authorization failure without logging a
            // second denial as an adapter error.
            denial = error;
            throw refused;
          }
          return adapter.save(key,before,value);
        },
      }}).open({...scope,kind:service,signal});

      function use(operation,work) {
        enter(service,operation);
        try { return work(); }
        catch (error) {
          if (error===refused) {
            const cause = denial;
            denial = undefined;
            throw cause;
          }
          if (signal.aborted) deny(service,operation,'REVOKED');
          deny(service,operation,error instanceof RangeError ? 'STORAGE_LIMIT' : 'STORAGE_FAILED');
        }
      }
      return Object.freeze({
        read() {
          const {data,revision,schema} = use('read',()=>scoped.read());
          live(service,'read','return');
          return {data,revision,schema};
        },
        update(schema,change,options={}) {
          return use('update',()=>{
            const {expectedRevision} = fields(options,['expectedRevision']);
            return scoped.update(schema,(data,previous)=>{
              const next = change(data,previous);
              if (isPromise(next)) {
                next.catch(()=>{});
                throw TypeError();
              }
              return copy(next,storageBytes);
            },{expectedRevision});
          });
        },
      });
    }

    function broker(service) {
      const available = handlers.get(service);
      return Object.freeze({async call(operation,input) {
        const handle = available.get(operation);
        if (!handle) {
          enter(service,'unknown');
          deny(service,'unknown','UNKNOWN_OPERATION');
        }
        enter(service,operation);
        if (pending>=maxPending || outstanding>=maxPendingTotal)
          deny(service,operation,'PENDING_LIMIT');
        let payload;
        try { payload = copy(input,maxBytes); }
        catch (error) {
          deny(service,operation,error instanceof RangeError ? 'MESSAGE_LIMIT' : 'INVALID_MESSAGE');
        }

        // Keep each slot occupied until the provider actually settles. A
        // timeout or caller departure cannot make stuck work unbounded.
        const controller = new AbortController();
        const request = Object.freeze({...scope,signal:controller.signal});
        const expiry = performance.now()+timeoutMs;
        const timer = setTimeout(()=>controller.abort(),timeoutMs);
        const lifetime = addAbortListener(signal,()=>controller.abort());
        const cancelled = new Promise(resolve=>addAbortListener(request.signal,()=>resolve(null)));
        async function run() {
          pending++; outstanding++;
          try {
            const result = handle(request,payload);
            const value = isPromise(result) ? await result : result;
            if (request.signal.aborted) return null;
            try { return {data:copy(value,maxBytes)}; }
            catch (error) {
              return {error:error instanceof RangeError ? 'MESSAGE_LIMIT' : 'INVALID_MESSAGE'};
            }
          } catch { return {error:'SERVICE_FAILED'}; }
          finally { pending--; outstanding--; }
        }
        try {
          const reply = await Promise.race([run(),cancelled]);
          live(service,operation,'return');
          if (!reply || performance.now()>=expiry) deny(service,operation,'TIMEOUT');
          if (reply.error) deny(service,operation,reply.error);
          return reply.data;
        } finally {
          clearTimeout(timer);
          lifetime[Symbol.dispose]();
          controller.abort();
        }
      }});
    }

    for (const service of grants) {
      requireValid(supports(service) && !Object.hasOwn(services,service));
      services[service] = stored(service) ? storage(service) : broker(service);
    }
    return {services:Object.freeze(services),charge,maxBytes};
  }

  // Host-provided intent ports share the same per-invocation call and
  // message budgets. Neither the counter nor mutable state reaches an app.
  const open = (...args)=>invocation(...args).services;
  return Object.freeze({supports,open,invocation});
}
