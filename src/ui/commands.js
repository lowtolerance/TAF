import {literal} from './literal.js';

// Build once per command scope. The caller routes only unhandled keys here,
// after the active modal and any text input have had first refusal.
export function createCommands(entries,{signal}={}) {
  const commands = new Map(), shortcuts = new Map();
  for (const {id,label,key,enabled=()=>true,run} of entries) {
    if (commands.size>=128 || typeof id!=='string' || id.length>128 ||
        !/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(id) || commands.has(id) ||
        typeof label!=='string' || !label.trim() || label.length>128 || label!==literal(label) ||
        typeof enabled!=='function' || typeof run!=='function') throw TypeError('Invalid or duplicate command');
    if (key!==undefined) {
      if (typeof key!=='string' || !/^[a-z0-9]$/i.test(key) || shortcuts.has(key.toLowerCase()))
        throw TypeError('Invalid or duplicate shortcut');
      shortcuts.set(key.toLowerCase(),id);
    }
    commands.set(id,{id,label,key:key?.toLowerCase(),enabled,run});
  }
  const allowed = command => !!command && !signal?.aborted && command.enabled()===true && !signal?.aborted;
  async function invoke(id) {
    const command = commands.get(id);
    if (!allowed(command)) return false;
    await command.run(signal);
    return !signal?.aborted;
  }
  return Object.freeze({
    list:()=>[...commands.values()].filter(allowed).map(({id,label,key})=>({id,label,key})),
    invoke,
    dispatch(key) {
      if (key.name!=='char' || key.ctrl || key.alt || key.super || key.hyper || key.meta || typeof key.ch!=='string') return Promise.resolve(false);
      return invoke(shortcuts.get(key.ch.toLowerCase()));
    },
  });
}
