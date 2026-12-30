import {parseArgs} from 'node:util';
import {Disconnected} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {openLocalSession} from '@lowtolerance/taf/term/client';
import {bitmapSurface,graphicsMode} from '@lowtolerance/taf/term/bitmap';
import {createLab} from './lab.js';
import {playLab} from './app.js';

const {values:{detect,graphics,cell}}=parseArgs({options:{
  detect:{type:'boolean'},graphics:{type:'string'},cell:{type:'string'},
}});
const size=/^([1-9]\d{0,2})x([1-9]\d{0,2})$/.exec(cell??'');
if((detect&&(graphics||cell)) || !['text','kitty','sixel'].includes(graphics??'text') ||
   (graphics==='sixel'&&!size) || (cell&&graphics!=='sixel')) {
  console.error('Usage: npm run physics -- [--detect | --graphics kitty | --graphics sixel --cell 8x16]');
  process.exit(2);
}
const terminal=stdioTransport();
let room;
try {
  const bitmap=graphics && bitmapSurface({...terminal.caps,kittyGraphics:graphics==='kitty',
    sixel:graphics==='sixel',cellWidth:Number(size?.[1]),cellHeight:Number(size?.[2])},graphics);
  const session=await openLocalSession(terminal,{detect,bitmap});
  const mode=detect?graphicsMode(terminal.caps,'auto'):bitmap?.mode;
  room=await createLab();
  await runApp(session,ui=>playLab(ui,room,{graphics:mode}));
} catch(error) {
  if(!(error instanceof Disconnected)) throw error;
} finally {
  room?.free();
  terminal.close();
}
