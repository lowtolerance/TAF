// Definitions hold trusted functions. All per-agent progress lives in JSON
// components so a single compiled policy can serve multiple worlds.
function check(ok, reason) {
  if (!ok) throw TypeError('Invalid AI '+reason);
}

function fields(obj, allowed) {
  check(obj && typeof obj==='object' &&
    [Object.prototype,null].includes(Object.getPrototypeOf(obj)),'record');
  for (const key of Reflect.ownKeys(obj)) {
    const field = Object.getOwnPropertyDescriptor(obj,key);
    check(typeof key==='string' && (!allowed || allowed.includes(key)) &&
      field.enumerable && Object.hasOwn(field,'value'),'field');
  }
  return obj;
}

function name(id) {
  check(typeof id==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(id),'name');
  return id;
}

function list(data, min, max) {
  check(Array.isArray(data) && data.length>=min && data.length<=max,'list length');
  return data;
}

function callback(run) {
  check(typeof run==='function' && Object.prototype.toString.call(run)==='[object Function]',
    'callback (expected synchronous function)');
  return run;
}

function predicate(value) {
  check(typeof value==='boolean','predicate result');
  return value;
}

function increment(ticks) {
  if (ticks===Number.MAX_SAFE_INTEGER) throw RangeError('AI tick limit reached');
  return ticks+1;
}

export function createStateMachine(options) {
  const {initial,states,any=[]} = fields(options,['initial','states','any']);
  const names = Object.keys(fields(states));
  check(names.length>0 && names.length<=1024,'state count');
  const transitions = new Map(names.map(id=>[name(id),null]));
  check(transitions.has(initial),'initial state');
  let remaining = 4096;
  function rules(data) {
    list(data,0,remaining);
    remaining -= data.length;
    return Array.from(data,entry=>{
      const {to,when} = fields(entry,['to','when']);
      check(transitions.has(to),'transition target');
      return {to,when:callback(when)};
    });
  }
  const global = rules(any);
  for (const id of names) transitions.set(id,rules(states[id]));

  function step(previous,context) {
    const {state,ticks} = fields(previous,['state','ticks']);
    check(transitions.has(state) && Number.isSafeInteger(ticks) && ticks>=0,'machine state');
    // At most one transition per simulation step, including self matches.
    for (const table of [global,transitions.get(state)]) {
      for (const {to,when} of table) {
        if (predicate(when(context,ticks,state)))
          return {state:to,ticks:to===state ? increment(ticks) : 1};
      }
    }
    return {state,ticks:increment(ticks)};
  }
  return Object.freeze({start:()=>({state:initial,ticks:0}),step});
}

export function createUtilitySelector(options) {
  const ids = new Set();
  const choices = Array.from(list(options,1,1024),entry=>{
    const {id,score} = fields(entry,['id','score']);
    check(!ids.has(name(id)),'duplicate choice');
    ids.add(id);
    return {id,score:callback(score)};
  });
  // Null explicitly disables a choice. Even a negative score can win.
  return context=>{
    let best = null, value = -Infinity;
    for (const {id,score} of choices) {
      const result = score(context);
      if (result===null) continue;
      check(Number.isFinite(result),'utility score');
      if (result>value) { value = result; best = id; }
    }
    return best;
  };
}

function compileTree(definition) {
  let remaining = 1024;
  function compile(node,depth) {
    check(depth<=64 && --remaining>=0,'tree size or depth');
    const types = Object.keys(fields(node)).filter(key=>key!=='reactive');
    check(types.length===1,'tree node');
    const [kind] = types;
    if (kind==='condition' || kind==='action') {
      check(!Object.hasOwn(node,'reactive'),'reactive leaf');
      return {kind,run:callback(node[kind])};
    }
    check(kind==='sequence' || kind==='selector','composite');
    const {reactive=kind==='selector'} = node;
    check(typeof reactive==='boolean','reactive flag');
    const children = Array.from(list(node[kind],1,remaining),child=>compile(child,depth+1));
    return {kind,children,reactive};
  }
  return compile(definition,1);
}

function validateProgress(root,previous) {
  const {status,path,ticks} = fields(previous,['status','path','ticks']);
  list(path,0,63);
  if (status!=='running') {
    check(['ready','success','failure'].includes(status) && !path.length && ticks===0,'tree state');
    return;
  }
  check(Number.isSafeInteger(ticks) && ticks>0,'action ticks');
  let node = root;
  for (const index of path) {
    check(node.children && Number.isInteger(index) && index>=0 && index<node.children.length,
      'running path');
    node = node.children[index];
  }
  check(node.kind==='action','running leaf');
}

export function createBehaviorTree(definition) {
  const root = compileTree(definition);
  function step(previous,context) {
    validateProgress(root,previous);
    const path = [];
    let ticks = 0;
    function visit(node,resuming) {
      const {run} = node;
      if (node.kind==='condition') return predicate(run(context)) ? 'success' : 'failure';
      if (node.kind==='action') {
        const elapsed = resuming ? previous.ticks : 0;
        const result = run(context,elapsed);
        check(['success','failure','running'].includes(result),'action result');
        if (result==='running') ticks = increment(elapsed);
        return result;
      }
      // A selector tries the next child after failure. A sequence proceeds
      // after success. Only the active branch can inherit elapsed ticks.
      const advance = node.kind==='selector' ? 'failure' : 'success';
      const active = resuming ? previous.path[path.length] : -1;
      const first = resuming && !node.reactive ? active : 0;
      for (let i=first;i<node.children.length;i++) {
        path.push(i);
        const result = visit(node.children[i],i===active);
        if (result==='running') return result;
        path.pop();
        if (result!==advance) return result;
      }
      return advance;
    }
    const status = visit(root,previous.status==='running');
    return {status,path,ticks};
  }
  return Object.freeze({start:()=>({status:'ready',path:[],ticks:0}),step});
}
