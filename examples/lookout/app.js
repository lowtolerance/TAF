import { createElement as h, runView } from '@lowtolerance/taf';
import { userInfo } from 'node:os';
import { openDemo } from './demo.js';
import { theme } from './look.js';

const localName = () => { try { return userInfo().username; } catch { return 'operator'; } };

/** One screen on a running hub. Grant `operator` only to a trusted terminal. */
export async function lookout(ui) {
  const {hub, name = 'viewer', operator = false, bell} = ui.services;
  const leave = hub.watch(bell);
  let failed = true;
  try {
    await ui.push(hub.board,{hub,name,operator});
    failed = false;
  } finally { leave(failed && !ui.signal.aborted); }
}

/** The preview entry: the practice store, held only while this screen is open. */
export default async function demo(ui) {
  let opened;
  try { opened = await openDemo(); }
  catch (error) {
    return runView(ui, ({exit}) => h('box',{title:'Lookout',center:true,w:58,h:7,padding:1}, h('column',{gap:1},
      h('text',{h:2},error.message), h('button',{onActivate:() => exit()},'Close'))),{theme});
  }
  try { await ui.push(lookout,{hub:opened.hub,name:localName(),operator:true}); }
  finally { await opened.close(); }
}
