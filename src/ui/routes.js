// MIT, lowtolerance/TAF. Transport independent, one history per caller.
const segment = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export function canonicalPath(value) {
  if (typeof value !== 'string' || value.length > 512 || !value.startsWith('/')) return null;
  if (value === '/') return value;
  return value.slice(1).split('/').every(s => segment.test(s)) ? value.toLowerCase() : null;
}

export function createNavigation({ authorize, dispatch, limit = 32, signal }) {
  if (typeof authorize !== 'function' || typeof dispatch !== 'function' ||
      (signal !== undefined && !(signal instanceof AbortSignal)) ||
      !Number.isInteger(limit) || limit < 1 || limit > 256) throw TypeError('Invalid navigation options');
  const routes = new Map();
  const history = [];
  let index = -1, busy = false;
  function register({ name, path }) {
    signal?.throwIfAborted();
    if (typeof path !== 'string' || path.length > 512) throw TypeError('Invalid route path');
    const variable = path.match(/\/:([a-z][a-z0-9_]{0,63})$/i);
    const base = variable ? path.slice(0, variable.index) : path;
    if (typeof name !== 'string' || !segment.test(name) || !canonicalPath(base) ||
        (variable && base === '/') || base !== base.toLowerCase() || routes.has(name) ||
        [...routes.values()].some(r => r.base === base && !!r.key === !!variable))
      throw TypeError('Invalid or duplicate route');
    const route = { name, base, key: variable?.[1] };
    routes.set(name, route);
    return () => { if (routes.get(name) === route) routes.delete(name); };
  }
  function resolve(value) {
    if (signal?.aborted) return null;
    const path = canonicalPath(value);
    if (!path) return null;
    const cut = path.lastIndexOf('/');
    for (const dynamic of [false, true]) for (const {name,base,key} of routes.values()) {
      if (!!key !== dynamic || (key ? path.slice(0,cut) : path) !== base) continue;
      return Object.freeze({name, path, params:Object.freeze(key ? {[key]:path.slice(cut+1)} : {})});
    }
    return null;
  }
  function href(name, params = {}) {
    const route = routes.get(name);
    if (signal?.aborted || !route) return null;
    const {base,key} = route;
    if (!key) return base;
    const id = params && Object.getOwnPropertyDescriptor(params,key)?.value;
    if (typeof id !== 'string' || !segment.test(id)) return null;
    const path = canonicalPath(base + '/' + id);
    return resolve(path)?.name === name ? path : null;
  }
  // An unresolved policy check must not keep a disconnected caller's
  // input loop alive. Once dispatch starts, await the entire child lifetime.
  async function allowed(target) {
    if (!signal) return authorize(target);
    const cancelled = Promise.withResolvers();
    const stop = () => cancelled.resolve(false);
    signal.addEventListener('abort',stop,{once:true});
    try { return await Promise.race([authorize(target),cancelled.promise]); }
    finally { signal.removeEventListener('abort',stop); }
  }
  function live(entry) {
    return entry && routes.get(entry.target.name) === entry.route &&
      resolve(entry.target.path)?.name === entry.target.name;
  }
  async function visit(value, position) {
    const target = resolve(value);
    if (!target || busy) return false;
    busy = true;
    const route = routes.get(target.name);
    const entry = {route,target};
    try {
      if (await allowed(target) !== true || !live(entry)) return false;
      const result = await dispatch(target);
      if ((result !== true && result !== undefined) || !live(entry)) return false;
      if (position != null) index = position;
      else if (history[index]?.route !== route || history[index]?.target.path !== target.path) {
        history.splice(index+1);
        history.push(entry);
        if (history.length > limit) history.shift();
        index = history.length-1;
      }
      return true;
    } finally { busy = false; }
  }
  async function move(i) {
    const entry = history[i];
    return live(entry) ? visit(entry.target.path,i) : false;
  }
  return { register, resolve, href, open:path => visit(path), back:()=>move(index-1),
    forward:()=>move(index+1), get current(){ return live(history[index]) ? history[index].target : null; } };
}
