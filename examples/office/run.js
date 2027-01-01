import {openLocalSession,capabilitiesFor} from '@lowtolerance/taf/term/client';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { parseArgs } from 'node:util';
import { Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { kindOf, localFiles } from './files.js';
import office from './app.js';

const usage = 'Usage: npm run office -- [file ...] [--mouse sgr|legacy|none] [--detect [--no-rbi] | --profile ansi|modern] [--clipboard]';
let services, rbi, mouse, detect, clipboard, profile;
try {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{profile:{type:'string'},detect:{type:'boolean'},'no-rbi':{type:'boolean'},clipboard:{type:'boolean'},mouse:{type:'string'},help:{type:'boolean',short:'h'}}});
  if (values.help) { console.log(usage+'\nOpens .md .txt .csv .tsv .grid .deck .db and .sqlite files. A new name starts a new file.'); process.exit(); }
  if (values.mouse && !['sgr','legacy','none'].includes(values.mouse)) throw Error(usage);
  ({mouse,detect,clipboard,profile}=values);
  if (profile !== undefined && (detect || !['ansi','modern'].includes(profile))) throw Error(usage);
  rbi = detect === true && !values['no-rbi'];
  const files = localFiles();
  const open = positionals.map(name => files.resolve(name));
  for (const path of open) if (!files.exists(path) && !kindOf(path)) throw Error(`Office cannot create ${path}. Use a name ending in .md, .txt, .csv, .grid, .deck or .db.`);
  services = {files,open};
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Ctrl+C copies inside Office. Ctrl+Q leaves.
const terminal = stdioTransport({interrupt:false,caps:profile && makeCaps(profile)}), saved = [];
services.files.saved = path => saved.push(path);
for (const signal of ['SIGHUP','SIGTERM']) process.once(signal,() => terminal.close());
try {
  // Terminals deliver a paste as single keys, so leave room for a long one.
  const session = await openLocalSession(terminal,{detect,rbi,mouse,maxKeys:1 << 18});
  // Local copy still works without an explicit OSC 52 grant.
  if (clipboard) services.clipboard = text => {
    if (Buffer.byteLength(text) <= 48000 && !session.closed && !session.transferring && capabilitiesFor(session).linkQuality!=='blocked')
      session.control(Buffer.from('\x1b]52;c;'+Buffer.from(text).toString('base64')+'\x07'));
  };
  await runApp(session,office,services);
} catch (error) {
  if (!(error instanceof Disconnected)) throw error;
} finally {
  terminal.close();
  for (const path of saved) try { console.error(`Unsaved work was kept in ${services.files.label(path)}`); } catch { /* the terminal is gone */ }
}
