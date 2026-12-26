#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { basename, relative, resolve } from 'node:path';
import { parseManifest } from '../services/manifest.js';
import { readFileSync, existsSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { examples, manifest, root, scaffold } from './project.js';
import { browserAudio, localAudio } from './audio.js';
import { loadApp } from './load.js';
import { formatInspection, inspectSession } from './inspect.js';
import { startServer } from './server.js';
import { runApp } from '../runtime/index.js';
import { TerminalSession, Disconnected } from '../session/index.js';
import { stdioTransport } from '../transport/stdio.js';

const usage = `TAF ${manifest.version}
  taf create <new-directory> [--template basic|jsx|horizon|reader]
  taf check [taf.json] [--target 1.3.0|1.4.0]
  taf packages --help
  taf locale check BASE.json TARGET.json --locale es
  taf locale pseudo BASE.json
  taf start [src/app.js] [--export name] [--mouse sgr|legacy|none] [--inspect] [--locale TAG] [--plain] [--audio]
  taf dev [src/app.js] [--export name] [--size COLSxROWS] [--port 3000] [--host 127.0.0.1] [--no-watch] [--inspect] [--reader] [--locale TAG] [--audio]
  taf dev --examples [--size COLSxROWS] [--inspect] [--reader] [--locale TAG]
  taf sqlite [database.sqlite] [--csv new-file.csv]
  taf sqlite [database.sqlite] --web [--port 3000]

An entry exports a TAF application function as default. Only run trusted projects.
--audio enables app sounds via @lowtolerance/taf-audio. With start, this uses local speakers.`;

async function main() {
  if (process.argv[2] === 'locale') {
    const { localeCommand } = await import('./locales.js');
    return console.log(localeCommand(process.argv.slice(3)));
  }
  if (process.argv[2] === 'packages') {
    const { packageCommand } = await import('./packages.js');
    return console.log(packageCommand(process.argv.slice(3)));
  }
  const {positionals:[command,arg,...rest],values:flags} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},
    target:{type:'string'},examples:{type:'boolean'},template:{type:'string'},export:{type:'string'},
    web:{type:'boolean'},mouse:{type:'string'},csv:{type:'string'},
    audio:{type:'boolean'},reader:{type:'boolean'},plain:{type:'boolean'},locale:{type:'string',multiple:true},
    size:{type:'string'},port:{type:'string'},host:{type:'string'},'no-watch':{type:'boolean'},inspect:{type:'boolean'},
  }});
  if (flags.version) return console.log(manifest.version);
  if (flags.help || !command) return console.log(usage);
  if (flags.target !== undefined && command !== 'check') throw Error(usage);
  if (flags.size !== undefined && command !== 'dev') throw Error(usage);
  if (flags.inspect && !['dev','start'].includes(command)) throw new Error(usage);
  if (flags.audio && (!['start','dev'].includes(command) || flags.examples || flags.plain))
    throw Error('Use --audio with a single app in dev or start. Plain sessions stay silent.');
  if (flags.reader && command !== 'dev') throw Error(usage);
  if (flags.plain && (command !== 'start' || (flags.mouse && flags.mouse !== 'none'))) throw Error(usage);
  let locale;
  if (flags.locale) {
    if (!['dev','start'].includes(command) || flags.locale.length !== 1 || flags.locale[0].length > 96)
      throw Error(usage);
    try { [locale] = Intl.getCanonicalLocales(flags.locale[0]); }
    catch { throw Error('Expected a valid locale tag such as en or es-MX'); }
  }
  if (rest.length || (flags.mouse !== undefined &&
      (command !== 'start' || !['sgr','legacy','none'].includes(flags.mouse)))) throw new Error(usage);
  if (command === 'check') {
    const target = flags.target ?? '1.3.0';
    if (Object.keys(flags).some(key=>key!=='target') || !['1.3.0','1.4.0'].includes(target))
      throw Error(usage);
    const path = arg ?? 'taf.json';
    const info = statSync(path,{throwIfNoEntry:false});
    if (!info) throw Error('Missing manifest. Run taf check from the project folder or supply a file path');
    if (!info.isFile() || info.size>8192) throw Error('Expected a manifest file of up to 8 KiB');
    const bytes = readFileSync(path);
    let descriptor;
    try {
      descriptor = parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{target});
    } catch (error) {
      // JSON.parse errors can echo arbitrary descriptor text to the terminal.
      if (error instanceof SyntaxError) throw Error('Malformed manifest JSON');
      if (error.code==='ERR_ENCODING_INVALID_ENCODED_DATA') throw Error('Save the manifest as UTF-8');
      if (error instanceof TypeError) throw Error('TAF '+target+' manifest check failed. '+error.message);
      throw error;
    }
    const {id,version,requires} = descriptor;
    return console.log('Valid for TAF '+target+'  '+id+'@'+version+'  required services '+(requires.join(', ')||'none'));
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
  if (command === 'start' || sqlite && !flags.web) {
    const fn = await loadApp(app);
    const speakers = flags.audio ? await localAudio(entry) : undefined;
    const services = sqlite ? {database:app.database,title:app.title} : {};
    if (speakers) services.audio = speakers.service;
    if (locale) services.locale = locale;
    if (flags.plain) services.plain = true;
    if (flags.csv) services.download=(_,csv)=>writeFileSync(flags.csv,csv,{flag:'wx',mode:0o600});
    let report, terminal;
    try {
      terminal = stdioTransport({alternateScreen:!flags.plain});
      const session = new TerminalSession(terminal,{mouse:flags.mouse,plain:flags.plain});
      if (flags.inspect) report = inspectSession(session);
      await runApp(session,fn,services);
    }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { terminal?.close(); await speakers?.close(); }
    if (report) {
      const last = report();
      console.error(last ? 'TAF · '+last.summary+'\n'+formatInspection(last) : 'TAF · No view inspected');
    }
    return;
  }
  const watch=!sqlite && !flags['no-watch'];
  const server = await startServer({
    audio:flags.audio ? await browserAudio(entry) : undefined,
    apps:flags.examples ? gallery : [app],
    host:flags.host, port:Number(flags.port ?? 3000), watch, inspect:flags.inspect, size:flags.size,
    project:flags.examples ? root : process.cwd(), reader:flags.reader, locale,
    allowedHost:process.env.CODEX_PREVIEW_HOST,
  });
  console.log('TAF '+manifest.version+'   '+server.url);
  console.log(watch ? 'Watching source files. Each save restarts the app.' : 'Live reload is off.');
  if (flags.host === '0.0.0.0') console.warn('Listening on all interfaces. Use a trusted network only.');
  for (const event of ['SIGTERM','SIGINT']) process.once(event,() => server.close());
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
