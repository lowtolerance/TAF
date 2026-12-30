import {createElement as h} from './node.js';

function caption({key,label}) {
  return key ? '['+key.toUpperCase()+'] '+label : label;
}

// A regular menu retains the existing focus, scrolling and pointer behavior.
// Bind visible command IDs, never indexes into a later (possibly reordered) list.
export function CommandMenu({commands,empty='No actions available',...layout}) {
  const entries = commands.list();
  if (!entries.length) return h('status',layout,empty);
  const items = entries.map(entry=>({
    label:caption(entry),
    action:async()=>{ await commands.invoke(entry.id); },
  }));
  return h('menu',{...layout,items});
}

// Render the same available shortcuts in compact or plain presentations.
// The caller routes unhandled keys after editing and modal handling.
export function commandHints(commands) {
  return commands.list().filter(entry=>entry.key).map(caption);
}
