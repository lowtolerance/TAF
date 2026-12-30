import { parseArgs } from 'node:util';
import { Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { openLocalSession } from '@lowtolerance/taf/term/client';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { bitmapSurface } from '@lowtolerance/taf/term/bitmap';
import craft from './app.js';
import {createRoom} from './room.js';

const { values:{tier,seed,cell,save,listen,player,phase} }=parseArgs({options:{
  phase:{type:'string',default:'day'}, save:{type:'string'}, listen:{type:'string'}, player:{type:'string',default:'local'},
  tier:{type:'string',default:'ansi16'}, seed:{type:'string',default:'1701'}, cell:{type:'string'},
}});
const phases={dawn:30,day:120,dusk:330,night:480};
const size=/^([1-9]\d{0,2})x([1-9]\d{0,2})$/.exec(cell??'');
if(!Object.hasOwn(phases,phase) || !['ansi16','indexed256','truecolor','detect','kitty','sixel'].includes(tier) ||
    !/^[a-zA-Z0-9_-]{1,12}$/.test(player) || save==='' ||
    (listen!==undefined && (!/^\d+$/.test(listen) || +listen<1 || +listen>65535)) ||
    !Number.isSafeInteger(Number(seed)) || (tier==='sixel' && !size)) {
  console.error('npm run craft -- --tier ansi16|indexed256|truecolor|detect|kitty|sixel [--seed 1701] [--phase dawn|day|dusk|night] [--save world.sqlite] [--player local] [--listen 2323] [--cell 8x16 for sixel]');
  process.exitCode=2;
} else {
  const store=save ? (await import('./store.js')).openStore(save,Number(seed)) : undefined;
  try {
    const room=createRoom({seed:Number(seed),store,startSeconds:phases[phase]});
    if(listen) {
      const server=await (await import('./host.js')).host(room,Number(listen));
      console.log('TAF-Craft local Telnet on 127.0.0.1 port '+server.address().port);
      await new Promise(resolve=>server.once('close',resolve));
    } else await local(room);
  } finally {
    store?.close();
  }
}

async function local(room) {
  const detect=tier==='detect', pixels=tier==='kitty'||tier==='sixel';
  // Local terminals use UTF-8 for the CP437 repertoire. Byte BBS sessions
  // keep their host's actual encoding and grants.
  const caps=detect ? undefined : makeCaps('modern',{
    color:tier==='ansi16' ? 16 : tier==='indexed256' ? 256 : 'truecolor',
    kittyGraphics:tier==='kitty', sixel:tier==='sixel',
    ...(size && {cellWidth:Number(size[1]),cellHeight:Number(size[2])}),
  });
  const terminal=stdioTransport({caps});
  let session;
  try {
    session=await openLocalSession(terminal,{detect,bitmap:pixels ? bitmapSurface(caps,tier) : undefined});
    await runApp(session,ui=>craft(ui,{room,id:player.toLowerCase(),name:player,graphics:detect||pixels}));
  } catch(error) {
    if(!(error instanceof Disconnected)) throw error;
  } finally {
    session?.close();
    terminal.close();
  }
}
