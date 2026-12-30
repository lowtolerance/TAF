import {isPromise} from 'node:util/types';
import {copy,fields} from '../security/resources.js';
import {canonicalPath,createNavigation} from '../ui/routes.js';
import {key,list,withPort} from './contracts.js';
import {createExchange} from './exchange.js';

const invalid = ()=>TypeError('Invalid intent configuration');
const unavailable = ()=>Error('Intent unavailable');
const address = ({app,action,version})=>Object.freeze({app,action,version});
const details = (contract,peer)=>contract ? {peer,intent:contract.action,intentVersion:String(contract.version)} : {};
function sync(answer) {
  if (isPromise(answer)) {
    answer.catch(()=>{});
    throw unavailable();
  }
  return answer;
}

function message(data,validate,limit) {
  const value = copy(data,limit);
  // A validator never gets a reference to the value that will be delivered.
  if (sync(validate(copy(value,limit)))!==true) throw unavailable();
  return value;
}

// A host supplies the contract registry out of band. An application can
// identify a contract but cannot replace either of its validators.
export function createIntentRouter(options,{targets,launch}) {
  const {contracts,authorize,authorizeInput,routes=[],exchange,maxDepth=4} =
    fields(options,['contracts','authorize','authorizeInput','routes','exchange','maxDepth']);
  if (typeof authorize!=='function' || (authorizeInput!==undefined && typeof authorizeInput!=='function') ||
      !Number.isInteger(maxDepth) || maxDepth<1 || maxDepth>16) throw invalid();
  const registered = new Map();
  for (const contract of list(contracts,256)) {
    const id = key(contract);
    if (registered.has(id)) throw invalid();
    registered.set(id,contract);
  }
  if (!registered.size) throw invalid();
  const documents = exchange===undefined ? undefined : createExchange(exchange);
  const links = new Map(), aliases = new Map();
  const rules = createNavigation({authorize:()=>false,dispatch:()=>false});
  for (const option of list(routes,256)) {
    const {name,path,intent,input,publicURL} = fields(option,['name','path','intent','input','publicURL']);
    const contract = registered.get(key(intent));
    if (!contract || contract.requiresDocument || typeof input!=='function') throw invalid();
    rules.register({name,path});
    // A public alias is a constant selected by the operator. Never decode
    // caller data into route parameters, document refs or redirects.
    if (publicURL!==undefined) {
      if (typeof publicURL!=='string' || publicURL.length>768 || !URL.canParse(publicURL) ||
          !canonicalPath(path) || aliases.has(publicURL)) throw invalid();
      const url = new URL(publicURL);
      if (url.protocol!=='https:' || !canonicalPath(url.pathname) ||
          publicURL!==url.origin+url.pathname) throw invalid();
      aliases.set(publicURL,path);
    }
    links.set(name,{name,path,contract,input});
  }

  function permit(pair,operation) {
    try { return sync(authorize(Object.freeze({...pair,operation})))===true; }
    catch { return false; }
  }

  function resolve(ctx,contract,available) {
    if (!contract || ctx.stack.length>=maxDepth || ctx.stack.includes(contract.app)) throw unavailable();
    const r = available.get(contract.app);
    if (!r || !r.report.manifest.actions.includes(contract.action)) throw unavailable();
    const {app:source,tenant,actor:user,publisher:sourcePublisher,sha256:sourceDigest} = ctx.event;
    const pair = {tenant,user,source,sourcePublisher,sourceDigest,target:contract.app,
      targetPublisher:r.origin.publisher,targetDigest:r.report.sha256,action:contract.action,version:contract.version};
    return {contract,pair,review:r.receipt.reviewId,binding:r.binding.app,
      scope:{tenant,user,source,target:contract.app,signal:ctx.signal,action:contract.action,version:contract.version}};
  }

  function samePeer(ctx,target) {
    const record = targets(ctx).get(target.contract.app);
    return record?.receipt.reviewId===target.review && record.binding.app===target.binding;
  }

  // Each side has its own live W7 invocation. Retain parent authority only
  // inside the host, even while the child controls the terminal.
  function delivery(ctx,inbound) {
    const {pair,contract,scope,input,ticket,source,live,allows} = inbound;
    const meta = details(contract,pair.source);
    function guard(operation) {
      if (!live() || !ctx.valid('receive') || !ctx.valid(operation) || !allows(operation) ||
          (operation==='read' && (!source.valid('share') || !allows('share'))))
        throw unavailable();
    }
    let document;
    try {
      ctx.attempt('receive');
      guard('receive');
      ctx.allow('receive',meta);
      if (ticket) {
        const shared = documents.redeem(ticket,scope,contract.accepts,()=>guard('read'));
        document = Object.freeze({...shared,read() {
          try {
            ctx.attempt('read');
            guard('read');
            if (!samePeer(source,inbound)) throw unavailable();
            ctx.allow('read',meta);
            const data = shared.read();
            if (!samePeer(source,inbound)) throw unavailable();
            return data;
          } catch {
            ticket.revoke();
            return ctx.deny('read',meta);
          }
        }});
      }
    } catch { return ctx.deny('receive',meta); }

    return {
      receive(request) {
        ctx.attempt('receive');
        try {
          if (key(request)!==key(contract)) throw unavailable();
          guard('receive');
          return Object.freeze({source:pair.source,input:copy(input,ctx.maxBytes),...document && {document}});
        } catch { return ctx.deny('receive',meta); }
      },
      reply(value) {
        try {
          ctx.attempt('reply');
          guard('reply');
          const result = message(value,contract.output,ctx.maxBytes);
          // A revoked or substituted selection cannot receive a successful
          // acknowledgement. Keep legacy invoke(viewDocument v1) semantics.
          if (document && result!=='cancelled' && (inbound.present ||
              contract.action==='paste-clipboard' || (contract.action==='view-document' && contract.version>1)))
            document.read();
          // A child could have been open for minutes. Verify current signed
          // authority at the asynchronous boundary, even between polls.
          if (!samePeer(source,inbound)) throw unavailable();
          guard('reply');
          ctx.allow('reply',meta);
          return result;
        } catch { return ctx.deny('reply',meta); }
      },
    };
  }

  return async function enter(ctx,ui,fn,inbound) {
    const received = inbound && delivery(ctx,inbound);
    const tickets = new WeakMap();
    let busy = false;
    const find = requested=>registered.get(key(requested));
    const visible = (contract,available)=>{
      try {
        const {pair} = resolve(ctx,contract,available);
        if (contract.requiresDocument && !(documents && ctx.valid('share') && available.get(contract.app).canRead() &&
            permit(pair,'share') && permit(pair,'read'))) return false;
        return ctx.valid('discover') && ctx.valid('send') &&
          permit(pair,'discover') && permit(pair,'send') && permit(pair,'receive');
      } catch { return false; }
    };

    function discover() {
      ctx.attempt('discover');
      ctx.allow('discover');
      const available = targets(ctx);
      const offers = [];
      for (const c of registered.values()) {
        if (!visible(c,available)) continue;
        const {label} = available.get(c.app).report.manifest;
        offers.push(Object.freeze({...address(c),label,accepts:c.accepts,requiresDocument:c.requiresDocument}));
      }
      return Object.freeze(offers);
    }

    function issue(request,ref) {
      ctx.attempt('share');
      let contract,ticket;
      try {
        contract = find(request);
        if (!documents || !contract?.accepts.length) throw unavailable();
        const available = targets(ctx);
        const target = resolve(ctx,contract,available);
        if (!available.get(contract.app).canRead()) throw unavailable();
        const allowed = ()=>ctx.valid('share') && ctx.valid('send') && permit(target.pair,'share') &&
          permit(target.pair,'send') && permit(target.pair,'receive') && permit(target.pair,'read');
        if (!allowed()) throw unavailable();
        ctx.allow('share',details(contract,contract.app));
        ticket = documents.issue(target.scope,ref);
        if (!contract.accepts.includes(ticket.type) || !allowed()) throw unavailable();
        return {target,ticket};
      } catch {
        ticket?.revoke();
        return ctx.deny('share',details(contract,contract?.app));
      }
    }

    function share(request,ref) {
      const {target,ticket} = issue(request,ref);
      tickets.set(ticket,target);
      return ticket;
    }

    async function dispatch(request,input,ticket,presentation) {
      ctx.attempt('send');
      if (busy) return ctx.deny('send');
      busy = true;
      let contract,claimed;
      try {
        contract = find(request);
        const target = resolve(ctx,contract,targets(ctx));
        if (presentation && !contract.requiresDocument) throw unavailable();
        if (contract.requiresDocument && !presentation && ticket===undefined) throw unavailable();
        if (ticket!==undefined) {
          const issued = tickets.get(ticket);
          if (!issued || issued.contract!==contract || issued.review!==target.review ||
              issued.binding!==target.binding) throw unavailable();
          tickets.delete(ticket);
          claimed = ticket;
        }
        if (!ctx.valid('send') || !permit(target.pair,'send')) throw unavailable();
        const payload = message(input,contract.input,ctx.maxBytes);
        function allows(operation) {
          if (!permit(target.pair,operation)) return false;
          if (!authorizeInput) return true;
          const decision = Object.freeze({...target.pair,operation});
          try { return sync(authorizeInput(decision,copy(payload,ctx.maxBytes)))===true; }
          catch { return false; }
        }
        const live = ()=>ctx.valid('send') && allows('send') && allows('receive');
        if (!live()) throw unavailable();
        if (presentation) {
          if (!allows('share') || !allows('read')) throw unavailable();
          const offer = issue(contract,presentation.ref);
          claimed = offer.ticket;
          if (offer.target.review!==target.review || offer.target.binding!==target.binding ||
              !live() || !allows('share') || !allows('read')) throw unavailable();
        }
        ctx.allow('send',details(contract,contract.app));
        const value = await launch(ctx,{...target,source:ctx,live,allows,input:payload,ticket:claimed,
          present:!!presentation},ui.push);
        if (!live() || !allows('reply')) throw unavailable();
        return value;
      } catch {
        return ctx.deny('send',details(contract,contract?.app));
      } finally {
        claimed?.revoke();
        busy = false;
      }
    }
    const invoke = (request,input,ticket)=>dispatch(request,input,ticket);

    // Only successful, currently authorized canonical paths enter history.
    // No payloads, documents or mutable route registration cross into an app.
    const canVisit = to=>{
      if (!to || ctx.signal.aborted) return false;
      try {
        ctx.attempt('discover');
        return visible(links.get(to.name).contract,targets(ctx));
      }
      catch { return false; }
    };
    const nav = createNavigation({signal:ctx.signal,authorize(to) {
      if (canVisit(to)) return true;
      const {contract} = links.get(to.name);
      try { ctx.deny('send',details(contract,contract.app)); } catch { return false; }
    },async dispatch(to) {
      const {contract,input} = links.get(to.name);
      try {
        await invoke(contract,sync(input(to)));
        return true;
      } catch { return false; }
    }});
    for (const {name,path} of links.values()) nav.register({name,path});
    const authorized = to=>canVisit(to) ? to : null;
    const navigation = Object.freeze({
      open:nav.open,back:nav.back,forward:nav.forward,
      get current() { return authorized(nav.current); },
      resolve:path=>authorized(nav.resolve(path)),
      href:(name,params)=>authorized(nav.resolve(nav.href(name,params)))?.path ?? null,
    });
    const port = Object.freeze({
      discover,invoke,share,navigation,
      present:(request,ref)=>dispatch(request,null,undefined,{ref}),
      async openURL(url) {
        if (typeof url!=='string' || url.length>768 || !aliases.has(url)) return false;
        return navigation.open(aliases.get(url));
      },
      incoming:inbound ? address(inbound.contract) : null,
      receive(request) {
        if (!received) {
          ctx.attempt('receive');
          return ctx.deny('receive');
        }
        return received.receive(request);
      },
    });
    const result = await withPort(ui,port,fn);
    return received ? received.reply(result) : result;
  };
}
