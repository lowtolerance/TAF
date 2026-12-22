#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { basename, relative, resolve } from 'node:path';
import { existsSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { examples, manifest, root, scaffold } from './project.js';
import { loadApp } from './load.js';
import { startServer } from './server.js';
import { runApp } from '../runtime/index.js';
import { TerminalSession, Disconnected } from '../session/index.js';
import { stdioTransport } from '../transport/stdio.js';

const usage = `TAF ${manifest.version}
  taf create <new-directory> [--template basic|jsx|horizon]
  taf start [src/app.js] [--export name]
  taf dev [src/app.js] [--export name] [--port 3000] [--host 127.0.0.1] [--no-watch]
  taf dev --examples
  taf sqlite [database.sqlite] [--csv new-file.csv]
  taf sqlite [database.sqlite] --web [--port 3000]

An entry exports a TAF application function as default. Only run trusted projects.`;

async function main() {
  const {positionals:[command,arg,...rest],values:flags} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},
    examples:{type:'boolean'},template:{type:'string'},export:{type:'string'},
    web:{type:'boolean'},csv:{type:'string'},
    port:{type:'string'},host:{type:'string'},'no-watch':{type:'boolean'},
  }});
  if (flags.version) return console.log(manifest.version);
  if (flags.help || !command) return console.log(usage);
  if (rest.length) throw new Error(usage);
  if (command === 'create') {
    const dir = scaffold(arg,flags.template);
    return console.log('Created '+dir+'\n  cd '+JSON.stringify(dir)+'\n  npm run dev\n\nFor a terminal session, run npm start.');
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
    const terminal = stdioTransport();
    const services = sqlite ? {database:app.database,title:app.title} : {};
    if (flags.csv) services.download=(_,csv)=>writeFileSync(flags.csv,csv,{flag:'wx',mode:0o600});
    try { await runApp(new TerminalSession(terminal),fn,services); }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { terminal.close(); }
    return;
  }
  const watch=!sqlite && !flags['no-watch'];
  const server = await startServer({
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
