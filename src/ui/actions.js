// The keyboard fallback is always discrete. Only a host with a real key-up
// signal may attach phases to a particular cell view's input queue.
export const report = Symbol('action report');

export function actionMap({actions,onAction}) {
  if (actions===undefined && onAction===undefined) return;
  if (!actions || typeof actions!=='object' || Array.isArray(actions) || typeof onAction!=='function')
    throw TypeError('Expected an action map and onAction handler');
  const bindings=new Map(), pressed=new Map(), counts=new Map();
  for (const [name,keys] of Object.entries(actions)) {
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(name) || !Array.isArray(keys) || !keys.length)
      throw TypeError('Expected a short action name and a list of keys');
    for (const key of keys) {
      if (typeof key!=='string' || !/^(?:[a-z][a-z0-9]{1,31}|[!-~])$/.test(key) ||
          key!==key.toLowerCase() || bindings.has(key))
        throw TypeError('Use unique lowercase key names or printable characters');
      if (bindings.size>=128) throw RangeError('Too many action bindings');
      bindings.set(key,name);
    }
  }
  function clear() {
    pressed.clear();
    counts.clear();
  }
  function dispatch(key) {
    if (key.ctrl || key.alt || key.shift || key.super || key.hyper || key.meta) return;
    const primary=key.name==='char' ? (key.ch===' ' ? 'space' : key.ch.toLowerCase()) : key.name;
    const base=key.baseKey?.toLowerCase();
    const phase=key[report]?.phase ?? 'tap';
    // A release may omit the alternate key sent with its press.
    const code=phase==='release' ? (pressed.get(primary) ?? base ?? primary)
      : bindings.has(base) ? base : primary;
    const name=bindings.get(code);
    if (!name) return;
    // An action may have multiple physical bindings. Publish only its edges.
    if (phase==='press') {
      if (pressed.size>=128 || pressed.has(primary)) return true;
      pressed.set(primary,code);
      const n=counts.get(name) ?? 0;
      counts.set(name,n+1);
      if (n) return true;
    } else if (phase==='release') {
      if (!pressed.delete(primary)) {
        const match=[...pressed].find(([,binding])=>binding===code);
        if (!match) return true;
        pressed.delete(match[0]);
      }
      const n=counts.get(name)-1;
      if (n) { counts.set(name,n); return true; }
      counts.delete(name);
    }
    return {name,phase};
  }
  return {dispatch,controls:Object.freeze({clear,held:name=>counts.has(name)})};
}
