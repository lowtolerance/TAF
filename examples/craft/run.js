import { parseArgs } from 'node:util';
import { Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { openLocalSession } from '@lowtolerance/taf/term/client';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { bitmapSurface } from '@lowtolerance/taf/term/bitmap';
import craft from './app.js';

const { values:{tier,seed,cell} }=parseArgs({options:{
  tier:{type:'string',default:'ansi16'}, seed:{type:'string',default:'1701'}, cell:{type:'string'},
}});
const size=/^([1-9]\d{0,2})x([1-9]\d{0,2})$/.exec(cell??'');
if(!['ansi16','indexed256','truecolor','detect','kitty','sixel'].includes(tier) ||
    !Number.isSafeInteger(Number(seed)) || (tier==='sixel' && !size)) {
  console.error('npm run craft -- --tier ansi16|indexed256|truecolor|detect|kitty|sixel [--seed 1701] [--cell 8x16 for sixel]');
  process.exitCode=2;
} else {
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
    await runApp(session,ui=>craft(ui,{seed:Number(seed),graphics:detect||pixels}));
  } catch(error) {
    if(!(error instanceof Disconnected)) throw error;
  } finally {
    session?.close();
    terminal.close();
  }
}
