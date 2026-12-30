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
    const parts = path === '/' ? [] : path.slice(1).split('/');
    const keys = new Set();
    const tokens = parts.map(part => {
      if (segment.test(part) && part === part.toLowerCase()) return {literal:part};
      if (!/^:[a-z][a-z0-9_]{0,63}$/i.test(part) || keys.has(part))
        throw TypeError('Invalid route segment');
      keys.add(part);
      return {key:part.slice(1)};
    });
    // Reject ties even when parameter names differ. More specific patterns
    // (including literal exceptions) always win, regardless of install order.
    if (!path.startsWith('/') || typeof name !== 'string' || !segment.test(name) || routes.has(name) ||
        [...routes.values()].some(r => r.tokens.length === tokens.length && r.variables === keys.size &&
          tokens.every(({literal},i) => !literal || !r.tokens[i].literal || literal === r.tokens[i].literal)))
      throw TypeError('Invalid or ambiguous route');
    const route = {name, tokens, variables:keys.size};
    routes.set(name, route);
    return () => { if (routes.get(name) === route) routes.delete(name); };
  }
  function resolve(value) {
    if (signal?.aborted) return null;
    const path = canonicalPath(value);
    if (!path) return null;
    const parts = path === '/' ? [] : path.slice(1).split('/');
    let winner;
    for (const route of routes.values()) {
      if (route.tokens.length !== parts.length || (winner && winner.variables <= route.variables)) continue;
      if (route.tokens.every(({literal},i) => !literal || literal === parts[i])) winner = route;
    }
    if (!winner) return null;
    const params = {};
    winner.tokens.forEach(({key},i) => { if (key) params[key] = parts[i]; });
    return Object.freeze({name:winner.name,path,params:Object.freeze(params)});
  }
  function href(name, params = {}) {
    const route = routes.get(name);
    if (signal?.aborted || !route) return null;
    const parts = [];
    for (const {key,literal} of route.tokens) {
      const value = literal ?? (params && Object.getOwnPropertyDescriptor(params,key)?.value);
      if (typeof value !== 'string' || !segment.test(value)) return null;
      parts.push(value);
    }
    const path = canonicalPath('/' + parts.join('/'));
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
  async function visit(value, position, recordOnly = false) {
    const target = resolve(value);
    if (!target || busy) return false;
    busy = true;
    const route = routes.get(target.name);
    const entry = {route,target};
    try {
      if (await allowed(target) !== true || !live(entry)) return false;
      const result = recordOnly ? true : await dispatch(target);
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
    forward:()=>move(index+1),
    // Record a screen reached through native controls without launching it twice.
    record:path=>visit(path,undefined,true),
    snapshot:()=>Object.freeze({index,paths:Object.freeze(history.map(e=>live(e)?e.target.path:null))}),
    get current(){ return live(history[index]) ? history[index].target : null; } };
}
