import {readFile,stat,writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {Disconnected} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {openLocalSession} from '@lowtolerance/taf/term/client';
import {bitmapSurface,graphicsMode} from '@lowtolerance/taf/term/bitmap';
import {createLab} from './lab.js';
import {playLab} from './app.js';

const {values:{detect,graphics,cell,resume,save}}=parseArgs({options:{
  resume:{type:'string'},save:{type:'string'},detect:{type:'boolean'},graphics:{type:'string'},cell:{type:'string'},
}});
const size=/^([1-9]\d{0,2})x([1-9]\d{0,2})$/.exec(cell??'');
if((detect&&(graphics||cell)) || !['text','kitty','sixel'].includes(graphics??'text') ||
   (graphics==='sixel'&&!size) || (cell&&graphics!=='sixel')) {
  console.error('Usage: npm run physics -- [--detect | --graphics kitty | --graphics sixel --cell 8x16] [--resume FILE] [--save NEWFILE]');
  process.exit(2);
}
// Opt-in local saves are plain command logs. The host supplies the path.
// Only create a new output file. Never overwrite an existing round.
let undertow;
if(resume!==undefined) {
  const info=await stat(resume);
  if(!info.isFile() || info.size>262144) throw RangeError('Invalid Undertow save file');
  undertow=JSON.parse(await readFile(resume,'utf8'));
}
const terminal=stdioTransport();
let room;
try {
  // The view and encoder must see the same explicit local grant. Keep the
  // terminal's encoding, palette and graphics-disabled policy authoritative.
  if(graphics==='kitty') terminal.caps.kittyGraphics=true;
  if(graphics==='sixel') Object.assign(terminal.caps,{
    sixel:true,cellWidth:Number(size[1]),cellHeight:Number(size[2]),
  });
  const bitmap=graphics && graphics!=='text'?live=>bitmapSurface(live,graphics):undefined;
  const session=await openLocalSession(terminal,{detect,bitmap});
  const mode=detect?graphicsMode(terminal.caps,'auto'):graphics;
  room=await createLab({undertow});
  await runApp(session,ui=>playLab(ui,room,{graphics:mode}));
  if(save!==undefined) {
    const state=room.saveUndertow();
    if(!state) throw Error('Open Undertow with U before saving this dimension');
    await writeFile(save,JSON.stringify(state)+'\n',{flag:'wx',mode:0o600});
  }
} catch(error) {
  if(!(error instanceof Disconnected)) throw error;
} finally {
  room?.free();
  terminal.close();
}
