import { parseArgs } from 'node:util';
import { Disconnected, TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { kindOf, localFiles } from './files.js';
import office from './app.js';

const usage = 'Usage: npm run office -- [file ...] [--mouse sgr|legacy|none]';
let services, mouse;
try {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{mouse:{type:'string'},help:{type:'boolean',short:'h'}}});
  if (values.help) { console.log(usage+'\nOpens .md .txt .csv .tsv .grid .deck .db and .sqlite files. A new name starts a new file.'); process.exit(); }
  if (values.mouse && !['sgr','legacy','none'].includes(values.mouse)) throw Error(usage);
  mouse = values.mouse;
  const files = localFiles();
  const open = positionals.map(name => files.resolve(name));
  for (const path of open) if (!files.exists(path) && !kindOf(path)) throw Error(`Office cannot create ${path}. Use a name ending in .md, .txt, .csv, .grid, .deck or .db.`);
  services = {files,open};
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Ctrl+C copies inside Office. Ctrl+Q leaves.
const terminal = stdioTransport({interrupt:false}), saved = [];
services.files.saved = path => saved.push(path);
// Also offer copied text to the system clipboard, where the terminal allows it.
services.clipboard = text => { if (Buffer.byteLength(text) < 70000) terminal.write(`\x1b]52;c;${Buffer.from(text).toString('base64')}\x07`); };
for (const signal of ['SIGHUP','SIGTERM']) process.once(signal,() => terminal.close());
try {
  // Terminals deliver a paste as single keys, so leave room for a long one.
  await runApp(new TerminalSession(terminal,{mouse,maxKeys:1 << 18}),office,services);
} catch (error) {
  if (!(error instanceof Disconnected)) throw error;
} finally {
  terminal.close();
  for (const path of saved) try { console.error(`Unsaved work was kept in ${services.files.label(path)}`); } catch { /* the terminal is gone */ }
}
