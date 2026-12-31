// Only the synchronous call to a component sees this cursor. No session, state
// or context value lives here between calls (including reentrant view draws).
let current;
const computing = {};
const providers = new WeakMap();

export function createContext(defaultValue) {
  function Provider({children}) { return children; }
  const context = Object.freeze({Provider, defaultValue});
  providers.set(Provider, context);
  return context;
}

function slot(kind, build) {
  if (!current?.instance) throw Error(kind + ' requires a function component inside createView or runView');
  const {instance, prior} = current;
  const index = instance.hooks.length;
  const previous = prior?.hooks[index];
  if (prior && previous?.kind !== kind) {
    throw Error(instance.name + ': hook order changed at slot ' + (index+1) +
      ' (expected ' + (previous?.kind ?? 'end') + ', got ' + kind + ')');
  }
  // Initializers, memo factories and nested renders cannot consume parent slots.
  const cursor = current;
  current = computing;
  try {
    // A restored signature checks every slot, but only state has a
    // previous cell. Recreate refs, memo values and effects in this worker.
    const hook = build(previous?.fresh ? undefined : previous);
    hook.kind = kind;
    instance.hooks.push(hook);
    return hook;
  } finally { current = cursor; }
}

export function useContext(context) {
  const scope = current?.scope;
  slot('useContext', previous => previous ?? {});
  if (!context || providers.get(context.Provider) !== context) throw TypeError('Expected a TAF context');
  for (let node = scope; node; node = node.parent) {
    if (node.context === context) return node.value;
  }
  return context.defaultValue;
}

function useSize(kind, field) {
  const size = current?.geometry?.[field];
  return slot(kind, previous => {
    if (!size) throw Error('Missing view geometry');
    const old = previous?.size;
    return old?.cols===size.cols && old.rows===size.rows && old.active.length===size.active.length &&
      old.active.every((name,i)=>name===size.active[i]) ? previous : {size};
  }).size;
}

// A bitmap may be mounted independently in multiple callers. Keep its
// quantization history beside that component, never on the shared RGB frame.
export function bitmapTarget() {
  const {instance,prior,geometry} = current ?? {};
  return {
    color:geometry?.encoding==='cp437' ? 16 : geometry?.color,
    history:instance && (instance.bitmap=prior?.bitmap ?? {}),
  };
}

export function useContainerSize() { return useSize('useContainerSize','size'); }
export function useViewportSize() { return useSize('useViewportSize','viewport'); }

export function useRef(initial) {
  return slot('useRef', previous => previous ?? {ref:{current:initial}}).ref;
}

function stateCell(value) {
  // Dispatch retains only this cell. Detach the view when the owner leaves.
  const cell = {value};
  cell.dispatch = action => {
    if (current && !cell.retired) throw Error('Cannot update state while rendering a component');
    if (!cell.update) return;
    const next = cell.reduce(cell.value,action);
    if (Object.is(next,cell.value)) return;
    cell.value = next;
    cell.update();
  };
  return cell;
}

function retire(cell) {
  cell.retired = true;
  cell.value = cell.update = cell.reduce = undefined;
}

function state(kind, reduce, initial, init) {
  const {cell} = slot(kind, previous => ({
    cell:previous?.cell ?? stateCell(init ? init(initial) : initial), reduce,
  }));
  return [cell.value,cell.dispatch];
}

function apply(value, action) { return typeof action === 'function' ? action(value) : action; }
function initialize(value) { return typeof value === 'function' ? value() : value; }

export function useState(initial) {
  return state('useState', apply, initial, initialize);
}

export function useReducer(reducer, initial, init) {
  if (typeof reducer !== 'function' || (init !== undefined && typeof init !== 'function'))
    throw TypeError('Expected a reducer and optional initializer');
  return state('useReducer', reducer, initial, init);
}

function unchanged(previous, deps) {
  if (deps === undefined) return false;
  if (!Array.isArray(deps)) throw TypeError('Expected a dependency array');
  const prior = previous?.deps;
  if (prior?.length !== deps.length) return false;
  for (let i = 0; i < deps.length; i++) if (!Object.is(prior[i],deps[i])) return false;
  return true;
}

export function useMemo(factory, deps) {
  return slot('useMemo', previous => unchanged(previous,deps)
    ? previous : {value:factory(),deps:deps?.slice()}).value;
}

export function useEffect(setup, deps) {
  if (typeof setup !== 'function') throw TypeError('Expected an effect function');
  slot('useEffect', previous => unchanged(previous,deps)
    ? previous : {setup,deps:deps?.slice()});
}

// A frame keeps only types, local child identities and hook slots. A key is
// relative to its parent, including a nested array or a keyed fragment. Widget
// IDs and layout paths are deliberately independent of component identity.
export function descend(cursor, type, key, index) {
  const {node,prior,scope,depth,instances} = cursor;
  const position = key == null ? index : typeof key + ':' + key;
  node.children ??= new Map();
  if (node.children.has(position)) throw Error('Duplicate JSX key among siblings: ' + key);
  const child = {type};
  node.children.set(position,child);
  const old = prior?.children?.get(position);
  // The preview host can match a type across modules on the first draw.
  const match = old?.type === type || old?.matches?.(type);
  const next = {node:child, prior:match ? old : undefined, scope, depth, instances, geometry:cursor.geometry};
  if (cursor.debug) {
    next.debug = cursor.debug;
    next.owner = cursor.owner;
  }
  return next;
}

export function renderComponent(type, props, source, cursor) {
  const saved = current;
  current = computing;
  try {
    if (!cursor) return type(props);
    const {node,scope,depth,instances} = cursor;
    const prior = cursor.prior?.instance;
    const instance = {name:type.name || 'Anonymous',depth,hooks:[],source};
    node.instance = instance;
    instances.push(instance);
    const context = providers.get(type);
    if (context) cursor.scope = {context,value:props.value,parent:scope};
    cursor.depth++;
    current = {instance,prior,scope,geometry:cursor.geometry};
    const result = type(props);
    if (prior && instance.hooks.length !== prior.hooks.length)
      throw Error(instance.name + ': hook order changed (fewer hooks than before)');
    if (cursor.debug) cursor.owner = cursor.debug.enter(cursor.owner,instance,props);
    return result;
  } finally { current = saved; }
}

function sync(result) {
  if (typeof result?.then === 'function') {
    Promise.resolve(result).catch(() => {});
    throw TypeError('TAF effects and cleanups must be synchronous');
  }
  return result;
}

function hasHooks(instance) { return instance.hooks.length > 0; }

function finish(errors) {
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new AggregateError(errors, 'Multiple component effects failed');
}

// Commit only after a successful layout and paint. No speculative subscriptions.
// Deactivate all retired dispatchers before any cleanup can publish an update.
export function componentRuntime(wake, restore, debug) {
  let root = restore?.(stateCell), instances = [], pending = false;
  function update() {
    if (pending) return;
    pending = true;
    wake?.();
  }
  function commit(frame) {
    const old = instances;
    root = frame?.node;
    instances = frame?.instances ?? [];
    // Identity and inspection still advance for hook-free components.
    // There is nothing to retain or retire when both frames lack hooks.
    if (!instances.some(hasHooks) && !old.some(hasHooks)) return;
    const retained = new Set();
    for (const instance of instances) {
      for (const hook of instance.hooks) {
        if (hook.cell) {
          retained.add(hook.cell);
          hook.cell.reduce = hook.reduce;
          hook.cell.update = update;
        } else if (hook.kind === 'useEffect') retained.add(hook);
      }
    }
    for (const instance of old) {
      for (const {cell} of instance.hooks) {
        if (cell && !retained.has(cell)) retire(cell);
      }
    }
    const errors = [];
    for (let i = old.length-1; i >= 0; i--) {
      const hooks = old[i].hooks;
      for (let j = hooks.length-1; j >= 0; j--) {
        const hook = hooks[j];
        if (!hook.cleanup || retained.has(hook)) continue;
        try {
          sync(hook.cleanup());
          debug?.effect('cleanup');
        } catch (error) { errors.push(error); }
      }
    }
    for (const instance of instances) {
      for (const hook of instance.hooks) {
        if (!hook.setup) continue;
        const setup = hook.setup;
        hook.setup = undefined;
        try {
          const cleanup = sync(setup());
          if (cleanup !== undefined && typeof cleanup !== 'function')
            throw TypeError(instance.name + ': an effect must return a cleanup function or undefined');
          hook.cleanup = cleanup;
          debug?.effect('setup');
        } catch (error) { errors.push(error); }
      }
    }
    finish(errors);
  }
  return {
    get tree() { return root; },
    get pending() { return pending; },
    begin() {
      pending = false;
      return {node:{}, prior:root, depth:0, instances:[]};
    },
    prepare(frame) {
      for (const instance of frame.instances) {
        for (const {cell,reduce} of instance.hooks) {
          if (cell && !cell.update) {
            cell.reduce = reduce;
            cell.update = update;
            (frame.fresh ??= []).push(cell);
          }
        }
      }
    },
    discard(frame) {
      if (root === frame.node) return;
      for (const cell of frame.fresh ?? []) retire(cell);
    },
    commit,
    dispose() { commit(undefined); },
    inspect() {
      return instances.map(({name,depth,hooks,source}) => {
        const item = {name,depth,hooks:hooks.map(hook => hook.kind)};
        if (source) {
          const {fileName,lineNumber,columnNumber} = source;
          item.source = {fileName,lineNumber,columnNumber};
        }
        return item;
      });
    },
  };
}
