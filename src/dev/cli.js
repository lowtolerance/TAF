#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { basename, relative, resolve } from 'node:path';
import { parseManifest } from '../services/manifest.js';
import { readFileSync, existsSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { examples, manifest, root, scaffold } from './project.js';
import { loadApp } from './load.js';
import { startServer } from './server.js';
import { runApp } from '../runtime/index.js';
import { TerminalSession, Disconnected } from '../session/index.js';
import { stdioTransport } from '../transport/stdio.js';

const usage = `TAF ${manifest.version}
  taf create <new-directory> [--template basic|jsx|horizon|reader]
  taf check [taf.json]
  taf start [src/app.js] [--export name] [--mouse sgr|legacy|none] [--audio]
  taf dev [src/app.js] [--export name] [--port 3000] [--host 127.0.0.1] [--no-watch] [--audio]
  taf dev --examples
  taf sqlite [database.sqlite] [--csv new-file.csv]
  taf sqlite [database.sqlite] --web [--port 3000]

An entry exports a TAF application function as default. Only run trusted projects.
--audio plays the sounds an app exports, through @lowtolerance/taf-audio.`;

async function main() {
  const {positionals:[command,arg,...rest],values:flags} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},
    examples:{type:'boolean'},template:{type:'string'},export:{type:'string'},
    web:{type:'boolean'},mouse:{type:'string'},csv:{type:'string'},
    port:{type:'string'},host:{type:'string'},'no-watch':{type:'boolean'},audio:{type:'boolean'},
  }});
  if (flags.version) return console.log(manifest.version);
  if (flags.help || !command) return console.log(usage);
  if (flags.audio && !['start','dev'].includes(command)) throw new Error(usage);
  if (rest.length || (flags.mouse !== undefined &&
      (command !== 'start' || !['sgr','legacy','none'].includes(flags.mouse)))) throw new Error(usage);
  if (command === 'check') {
    if (Object.keys(flags).length) throw Error(usage);
    const path = arg ?? 'taf.json';
    const info = statSync(path,{throwIfNoEntry:false});
    if (!info) throw Error('Missing manifest. Run taf check from the project folder or supply a file path');
    if (!info.isFile() || info.size>8192) throw Error('Expected a manifest file of up to 8 KiB');
    const bytes = readFileSync(path);
    let descriptor;
    try {
      descriptor = parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    } catch (error) {
      // JSON.parse errors can echo arbitrary descriptor text to the terminal.
      if (error instanceof SyntaxError) throw Error('Malformed manifest JSON');
      if (error.code==='ERR_ENCODING_INVALID_ENCODED_DATA') throw Error('Save the manifest as UTF-8');
      if (error instanceof TypeError) throw Error('TAF 1.3.0 manifest check failed. '+error.message);
      throw error;
    }
    const {id,version,requires} = descriptor;
    return console.log('Valid for TAF 1.3.0  '+id+'@'+version+'  required services '+(requires.join(', ')||'none'));
  }
  if (command === 'create') {
    const dir = scaffold(arg,flags.template);
    const check = ['reader','jsx'].includes(flags.template) ? '\n  npm test' : '';
    return console.log('Created '+dir+'\n  cd '+JSON.stringify(dir)+check+'\n  npm run dev\n\nFor a terminal session, run npm start.');
  }
  const sqlite = command === 'sqlite';
  let gallery = examples;
  if (sqlite || flags.examples) {
    const api = await import('node:sqlite').catch(()=>null);
    if (!api?.DatabaseSync.prototype.setAuthorizer) {
      if (sqlite) throw new Error('SQLite Browser requires node:sqlite authorization. Use Node.js 24.22 or newer.');
      gallery = examples.filter(app=>app.icon!=='database');
    }
  }
  if (!['dev','start','sqlite'].includes(command) || flags.examples && (arg || command !== 'dev') ||
      (!sqlite && (flags.web || flags.csv)) || (flags.web && flags.csv))
    throw new Error(usage);
  const entry = resolve(arg ?? 'src/app.js');
  const app = sqlite ? {...examples.find(a=>a.icon==='database')} : {
    entry, name:basename(process.cwd()),path:relative(process.cwd(),entry),
    exportName:flags.export ?? 'default',icon:'code'};
  if (sqlite && arg) {
    if (!existsSync(entry) || !statSync(entry).isFile()) throw new Error('Expected an existing database file.');
    if (flags.web && flags.host==='0.0.0.0') throw new Error('Keep local database files on loopback.');
    app.database=realpathSync(entry);
    app.title=basename(entry);
    app.path=app.title;
  }
  if (!sqlite && !flags.examples && !existsSync(entry)) throw new Error('Missing app entry: '+entry);
  // The engine is the project's own optional dependency, never TAF's.
  function engine(path) {
    try { return pathToFileURL(createRequire(resolve('package.json')).resolve('@lowtolerance/taf-audio'+path)).href; }
    catch { throw new Error('Install @lowtolerance/taf-audio in this project to use --audio'); }
  }
  if (command === 'start' || sqlite && !flags.web) {
    const fn = await loadApp(app);
    const terminal = stdioTransport();
    const services = sqlite ? {database:app.database,title:app.title} : {};
    let speakers;
    if (flags.audio) {
      const {sounds} = await import(pathToFileURL(entry).href);
      const {createLocalAudio} = await import(engine(''));
      if (sounds) { speakers = createLocalAudio({bank:sounds}); services.audio = speakers.service; }
    }
    if (flags.csv) services.download=(_,csv)=>writeFileSync(flags.csv,csv,{flag:'wx',mode:0o600});
    try { await runApp(new TerminalSession(terminal,{mouse:flags.mouse}),fn,services); }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { terminal.close(); await speakers?.close(); }
    return;
  }
  const watch=!sqlite && !flags['no-watch'];
  let audio;
  if (flags.audio) { const module = engine('/preview'); audio = {module,routes:(await import(module)).routes}; }
  const server = await startServer({
    audio,
    apps:flags.examples ? gallery : [app],
    host:flags.host, port:Number(flags.port ?? 3000), watch,
    project:flags.examples ? root : process.cwd(),
    allowedHost:process.env.CODEX_PREVIEW_HOST,
  });
  console.log('TAF '+manifest.version+'   '+server.url);
  console.log(watch ? 'Watching source files. Each save restarts the app.' : 'Live reload is off.');
  if (flags.host === '0.0.0.0') console.warn('Listening on all interfaces. Use a trusted network only.');
  for (const event of ['SIGTERM','SIGINT']) process.once(event,() => server.close());
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
