// MIT, lowtolerance/TAF. Transport independent, one history per caller.
const segment = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export function canonicalPath(value) {
  if (typeof value !== 'string' || value.length > 512 || !value.startsWith('/')) return null;
  if (value === '/') return value;
  return value.slice(1).split('/').every(s => segment.test(s)) ? value.toLowerCase() : null;
}

export function createNavigation({ authorize, dispatch, limit = 32 }) {
  if (typeof authorize !== 'function' || typeof dispatch !== 'function' ||
      !Number.isInteger(limit) || limit < 1 || limit > 256) throw TypeError('Invalid navigation options');
  const routes = new Map();
  let history = [], index = -1, busy = false;
  function register({ name, path }) {
    const variable = path?.match?.(/\/:([a-z][a-z0-9_]*)$/i);
    const base = variable ? path.slice(0, variable.index) : path;
    if (typeof name !== 'string' || !segment.test(name) || !canonicalPath(base) ||
        base !== base.toLowerCase() || routes.has(name) ||
        [...routes.values()].some(r => r.base === base && !!r.key === !!variable))
      throw TypeError('Invalid or duplicate route');
    const route = { name, base, key: variable?.[1] };
    routes.set(name, route);
    return () => { if (routes.get(name) === route) routes.delete(name); };
  }
  function resolve(value) {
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
    if (!route) return null;
    const {base,key} = route;
    if (!key) return base;
    const id = params[key];
    if (typeof id !== 'string' || !segment.test(id)) return null;
    const path = canonicalPath(base + '/' + id);
    return resolve(path)?.name === name ? path : null;
  }
  async function visit(value, position) {
    const target = resolve(value);
    if (!target || busy) return false;
    busy = true;
    const route = routes.get(target.name);
    try {
      if (!await authorize(target) || routes.get(target.name) !== route ||
          resolve(value)?.name !== target.name || await dispatch(target) === false) return false;
      if (position != null) index = position;
      else if (history[index]?.route !== route || history[index]?.target.path !== target.path) {
        history.splice(index+1);
        history.push({route,target});
        if (history.length > limit) history.shift();
        index = history.length-1;
      }
      return true;
    } finally { busy = false; }
  }
  async function move(i) {
    const entry = history[i];
    return !!entry && routes.get(entry.target.name) === entry.route &&
      resolve(entry.target.path)?.name === entry.target.name && visit(entry.target.path,i);
  }
  return { register, resolve, href, open:path => visit(path), back:()=>move(index-1),
    forward:()=>move(index+1), get current(){ return history[index]?.target ?? null; } };
}
