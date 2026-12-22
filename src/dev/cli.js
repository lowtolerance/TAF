#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { basename, relative, resolve } from 'node:path';
import { existsSync } from 'node:fs';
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

An entry exports a TAF application function as default. Only run trusted projects.`;

async function main() {
  const {positionals:[command,arg,...rest],values:flags} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},
    examples:{type:'boolean'},template:{type:'string'},export:{type:'string'},
    port:{type:'string'},host:{type:'string'},'no-watch':{type:'boolean'},
  }});
  if (flags.version) return console.log(manifest.version);
  if (flags.help || !command) return console.log(usage);
  if (rest.length) throw new Error(usage);
  if (command === 'create') {
    const dir = scaffold(arg,flags.template);
    return console.log('Created '+dir+'\n  cd '+JSON.stringify(dir)+'\n  npm run dev\n\nFor a terminal session, run npm start.');
  }
  if (!['dev','start'].includes(command) || flags.examples && (arg || command !== 'dev'))
    throw new Error(usage);
  const entry = resolve(arg ?? 'src/app.js');
  const app = {entry, name:basename(process.cwd()),path:relative(process.cwd(),entry),
    exportName:flags.export ?? 'default',icon:'code'};
  if (!flags.examples && !existsSync(entry)) throw new Error('Missing app entry: '+entry);
  if (command === 'start') {
    const fn = await loadApp(app);
    const terminal = stdioTransport();
    try { await runApp(new TerminalSession(terminal),fn); }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { terminal.close(); }
    return;
  }
  const server = await startServer({
    apps:flags.examples ? examples : [app],
    host:flags.host, port:Number(flags.port ?? 3000), watch:!flags['no-watch'],
    project:flags.examples ? root : process.cwd(),
    allowedHost:process.env.CODEX_PREVIEW_HOST,
  });
  console.log('TAF '+manifest.version+'   '+server.url);
  console.log(flags['no-watch'] ? 'Live reload is off.' : 'Watching source files. Each save restarts the app.');
  if (flags.host === '0.0.0.0') console.warn('Listening on all interfaces. Use a trusted network only.');
  for (const event of ['SIGTERM','SIGINT']) process.once(event,() => server.close());
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
