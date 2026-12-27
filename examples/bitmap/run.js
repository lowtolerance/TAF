// A local host. The person at this terminal grants graphics on the command
// line. The app itself cannot ask for them or see which path was used.
import { parseArgs } from 'node:util';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { bitmapSurface } from '@lowtolerance/taf/term/bitmap';
import plasma from './app.js';

const { values:{graphics,cell} } = parseArgs({options:{
  graphics:{type:'string',default:'text'}, cell:{type:'string'},
}});
const size = /^([1-9]\d{0,2})x([1-9]\d{0,2})$/.exec(cell ?? '');
if (!['text','kitty','sixel'].includes(graphics) || (graphics==='sixel' && !size)) {
  console.error('Usage: npm run bitmap -- [--graphics text|kitty|sixel] [--cell 8x16]\nSixel needs the pixel size of one character cell.');
  process.exit(2);
}
const terminal = stdioTransport();
try {
  const bitmap = bitmapSurface({...terminal.caps,kittyGraphics:graphics==='kitty',sixel:graphics==='sixel',
    cellWidth:Number(size?.[1]),cellHeight:Number(size?.[2])},graphics);
  await runApp(new TerminalSession(terminal,{bitmap}),plasma);
} catch (error) {
  if (!(error instanceof Disconnected)) throw error;
} finally {
  terminal.close();
}
