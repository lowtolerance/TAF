#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { basename, relative, resolve, sep } from 'node:path';
import { projectCLI } from './peer.js';
import { makeCaps } from '../term/caps.js';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { examples, manifest, root, scaffold, sourceEntry } from './project.js';
import { browserAudio, localAudio } from './audio.js';
import { loadApp } from './load.js';
import { formatInspection, inspectSession } from './inspect.js';
import { startServer } from './server.js';
import { runApp } from '../runtime/index.js';
import { openLocalSession } from '../term/client.js';
import { Disconnected } from '../session/index.js';
import { stdioTransport } from '../transport/stdio.js';

const usage = `TAF ${manifest.version}
  taf copilot [file] [--runtime DIR] [--ask QUESTION] [--diagnostic CODE] [--capture FILE] [--json | --interactive]
              [--lines FIRST-LAST] [--ollama MODEL | --llama MODEL] [--demo]
  taf studio [directory [--trust-project] [--write]] [--profile ansi|modern] [--detect] [--mouse sgr|legacy|none] [--plain] [--syncterm-audio] [--syncterm-cache] [--client-report]
  taf studio --web [--port 3000] [--size COLSxROWS]   (bundled samples only)
  taf studio DIRECTORY --web --trust-project [--port 3000] [--size COLSxROWS]
  taf create <new-directory> [--template basic|minimal|ui|jsx|tsx|horizon|reader]
  taf runtime <directory> [--verify] [--profile core|ui|web|full] [--app NAME ...] [--feature NAME ...] [--json]
  taf check|validate [taf.json] [--target 1.3.0|1.4.0|1.5.0] [--json]
  taf api [--all | --module SPECIFIER [--symbol NAME] | --component NAME |
           --schema NAME | --diagnostic CODE | --example NAME] [--json]
  taf build --standalone [--json]              (bundle a JS terminal app as dist/terminal.mjs)
  taf build [--web [--min-cols 56]] [--json]      (--web writes one self-contained page to dist/web/index.html)
  taf test [--json]
  taf qualify [--target 1.3.0|1.4.0|1.5.0] [--size COLSxROWS] [--key KEY ...]
              [--replay FILE] [--asset assets/file ...] [--json]
  taf package [--target 1.3.0|1.4.0|1.5.0] [--asset assets/file ...] [--json]
  taf capture [entry] [--profile ansi|modern|web] [--size COLSxROWS] [--plain] [--inspect] [--debug] [--json]
      Ordered input: --key enter --click COL,ROW --tap COL,ROW --resize COLSxROWS --text TEXT --advance MS|frame
      Record synthetic inputs and frames: [--seed N] [--reduced-motion] [--record NEW.json]
      Verify saved inputs and frames: --replay FILE.json [--inspect] [--debug] [--json]
  taf packages --help
  taf registry --help
  taf locale check BASE.json TARGET.json --locale es
  taf locale pseudo BASE.json
  taf start|run [entry] [--profile ansi|modern] [--export name] [--detect] [--mouse sgr|legacy|none] [--inspect] [--debug] [--locale TAG] [--plain] [--audio | --syncterm-audio] [--syncterm-cache] [--syncterm-font FILE] [--client-report]
  taf dev [entry] [--export name] [--size COLSxROWS] [--port 3000] [--host 127.0.0.1] [--hot|--no-watch] [--inspect] [--debug] [--reader] [--locale TAG] [--audio]
  taf dev --examples [--size COLSxROWS] [--inspect] [--debug] [--reader] [--locale TAG]
  taf sqlite [database.sqlite] [--csv new-file.csv] [--detect] [--client-report]
  taf sqlite [database.sqlite] --web [--port 3000]

An entry exports a TAF application function as default. Only run trusted projects.
Studio opens local sources read-only. --write grants source saves. --trust-project
allows code execution with your OS permissions. Web Studio opens one trusted project on
loopback for browsing, validation and previews. Saves, builds, tests and archives require terminal Studio.
--debug adds bounded diagnostics for synthetic sessions. Browser debugging requires loopback.
--audio enables app sounds via @lowtolerance/taf-audio. With start, this uses local speakers.`;

async function main() {
  if (process.argv[2]==='copilot') {
    const {copilotCommand}=await import('./copilot.js');
    return copilotCommand(process.argv.slice(3));
  }
  if (['api','check','validate','runtime','build','test','package','capture','qualify'].includes(process.argv[2]) &&
      !process.argv.slice(3).some(arg=>arg==='--help' || arg==='-h')) {
    const { projectCommand } = await import('./commands.js');
    return projectCommand(process.argv[2],process.argv.slice(3));
  }
  if (process.argv[2] === 'locale') {
    const { localeCommand } = await import('./locales.js');
    return console.log(localeCommand(process.argv.slice(3)));
  }
  if (process.argv[2] === 'packages') {
    const { runPackageCommand } = await import('./packages.js');
    return runPackageCommand(process.argv.slice(3));
  }
  if (process.argv[2] === 'registry') {
    const { runRegistryCommand } = await import('./registry.js');
    return runRegistryCommand(process.argv.slice(3));
  }
  const {positionals:[verb,arg,...rest],values:flags} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},
    profile:{type:'string'},examples:{type:'boolean'},template:{type:'string'},export:{type:'string'},
    'trust-project':{type:'boolean'},write:{type:'boolean'},hot:{type:'boolean'},web:{type:'boolean'},mouse:{type:'string'},csv:{type:'string'},
    'syncterm-font':{type:'string'},'client-report':{type:'boolean'},'syncterm-cache':{type:'boolean'},'syncterm-audio':{type:'boolean'},detect:{type:'boolean'},audio:{type:'boolean'},reader:{type:'boolean'},plain:{type:'boolean'},locale:{type:'string',multiple:true},
    size:{type:'string'},port:{type:'string'},host:{type:'string'},'no-watch':{type:'boolean'},inspect:{type:'boolean'},debug:{type:'boolean'},
  }});
  const studio = verb==='studio';
  const command = studio ? (flags.web?'dev':'start') : verb==='run' ? 'start' : verb;
  if (flags.version) return console.log(manifest.version);
  if (flags.help || !command) return console.log(usage);
  if (studio) {
    const allowed = flags.web ? ['web','size','port','trust-project'] : ['trust-project','write','mouse','profile','plain','detect','syncterm-audio','syncterm-cache','client-report'];
    if (Object.keys(flags).some(k=>!allowed.includes(k)) || (flags.web && arg!==undefined && !flags['trust-project']) ||
        ((flags.write || flags['trust-project']) && !arg) || arg==='')
      throw Error('Use taf studio --web for samples, taf studio DIRECTORY --web --trust-project for a trusted preview or taf studio DIRECTORY [--trust-project] [--write] in a terminal.');
  } else if (flags['trust-project'] || flags.write) throw Error(usage);
  const localTerminal = command==='start' || (command==='sqlite' && !flags.web);
  if (flags['client-report'] && !localTerminal) throw Error('Use --client-report with terminal Studio, SQLite or start.');
  if (flags.detect && (!localTerminal || flags.profile || flags.plain))
    throw Error('Use --detect in a terminal without --plain or a forced profile.');
  if (flags.profile !== undefined && (command!=='start' || !['ansi','modern'].includes(flags.profile))) throw Error(usage);
  if (flags.hot && (command!=='dev' || flags.examples || flags['no-watch'] || flags.host==='0.0.0.0'))
    throw Error('Use --hot on loopback with a watched single project. See taf dev --help.');
  if (flags.size !== undefined && command !== 'dev') throw Error(usage);
  if ((flags.inspect || flags.debug) && !['dev','start'].includes(command)) throw new Error(usage);
  const fontFile=flags['syncterm-font'];
  if (fontFile !== undefined && (command!=='start' || studio || flags.plain || !fontFile || flags.examples))
    throw Error('Use --syncterm-font FILE with terminal start in ANSI mode.');
  const nativeAudio=flags['syncterm-audio'];
  if (flags['syncterm-cache'] && (!flags.detect || !(nativeAudio || fontFile)))
    throw Error('Use --syncterm-cache with --detect and --syncterm-audio or --syncterm-font.');
  if (nativeAudio && (command!=='start' || flags.audio || flags.plain || flags.examples))
    throw Error('Use --syncterm-audio alone with terminal Studio or start in ANSI mode.');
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
  if (command === 'create') {
    const dir = scaffold(arg,flags.template);
    const check = ['reader','jsx','tsx'].includes(flags.template) ? '\n  npm test' : '';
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
      (!sqlite && !studio && (flags.web || flags.csv)) || (flags.web && flags.csv))
    throw new Error(usage);
  const entry = studio ? resolve(root,'examples/studio/app.js') : sqlite || flags.examples ? resolve(arg ?? 'src/app.js') : sourceEntry(process.cwd(),arg);
  const app = studio ? {...examples.find(a=>a.name==='TAF Studio')} : sqlite ? {...examples.find(a=>a.icon==='database')} : {
    entry, name:basename(process.cwd()),path:relative(process.cwd(),entry),
    exportName:flags.export ?? 'default',icon:'code'};
  if (sqlite && arg) {
    if (!existsSync(entry) || !statSync(entry).isFile()) throw new Error('Expected an existing database file.');
    if (flags.web && flags.host==='0.0.0.0') throw new Error('Keep local database files on loopback.');
    app.database=realpathSync(entry);
    app.title=basename(entry);
    app.path=app.title;
  }
  if (!sqlite && !studio && !flags.examples) {
    const local = projectCLI(entry);
    if (local) return import(local);
  }
  if (command === 'start' || sqlite && !flags.web) {
    const fn = studio && arg ? (await import('../../examples/studio/app.js')).projectStudio({
      directory:arg,trust:!!flags['trust-project'],writable:!!flags.write,
    }) : await loadApp(app);
    // The terminal command owns this process. Project-relative I/O in its
    // trusted workers should resolve exactly like running from the checkout.
    if (studio && flags['trust-project']) process.chdir(arg);
    const speakers = flags.audio ? await localAudio(entry) : undefined;
    const services = sqlite ? {database:app.database,title:app.title} : {};
    if (speakers) services.audio = speakers.service;
    if (locale) services.locale = locale;
    if (flags.plain) services.plain = true;
    if (flags.csv) services.download=(_,csv)=>writeFileSync(flags.csv,csv,{flag:'wx',mode:0o600});
    let native, font, report, terminal, session, debug, tools;
    const reporter = flags['client-report'] && await import('../term/client.js');
    if (flags.debug) tools = await import('./debug.js');
    try {
      terminal = stdioTransport({alternateScreen:!flags.plain,caps:flags.profile && makeCaps(flags.profile)});
      session = await openLocalSession(terminal,{detect:flags.detect,diagnostics:!!reporter,mouse:flags.mouse,plain:flags.plain});
      if (fontFile) {
        const {createSyncTermFont}=await import('../transport/syncterm-font.js');
        font=await createSyncTermFont(session,{granted:true,fonts:readFileSync(fontFile),cache:flags['syncterm-cache']===true});
      }
      if (nativeAudio) {
        const {createSyncTermAudio}=await import('../transport/syncterm-audio.js');
        const media = flags.detect && await import('../term/media.js');
        async function open(options) {
          if (!media) return createSyncTermAudio(session,options);
          const result=await media.negotiateMedia(session,{
            ...options,cacheConsent:flags['syncterm-cache']===true,
          });
          return result.audio;
        }
        const sounds=studio ? {'studio.test':{synth:{wave:'sine',freq:660,hold:.12},gain:.5}}
          : (await import(pathToFileURL(entry).href)).sounds;
        native=await open({granted:true,consent:true,sounds});
        services.audio=native;
        if (studio && native.supported) {
          // Live previews borrow the terminal. Keep the Tools tone available
          // after teardown without granting the worker any host handles.
          services.audio={play:()=>native.play('studio.test')};
          services.previewAudio=async bank=>{
            native.dispose();
            native=await open({granted:true,consent:true,
              sounds:{...sounds,...Object.fromEntries(Object.entries(bank).filter(([id])=>id!=='studio.test').slice(0,127))}});
            const owner=native;
            return {...owner,dispose(){
              owner.stopAll();
              for (const channel of ['music','effects','ambience']) owner.setLevel(channel,1);
            }};
          };
        }
      }
      if (tools) debug = tools.debugSession(session);
      if (flags.inspect || flags.debug) report = inspectSession(session);
      await runApp(session,fn,services);
    }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally {
      const snapshot = reporter && session && reporter.clientDiagnostics(session,native ?? speakers?.service);
      native?.dispose();
      font?.dispose();
      terminal?.close();
      await speakers?.close();
      if (snapshot) console.error(JSON.stringify(snapshot));
      if (debug) {
        session.close();
        debug.close();
        console.error(tools.formatDebug(debug.snapshot()));
      }
    }
    if (report) {
      const last = report();
      console.error(last ? 'TAF · '+last.summary+'\n'+formatInspection(last) : 'TAF · No view inspected');
    }
    return;
  }
  let studioDirectory;
  if (studio && flags.web && arg) {
    // Only this CLI invocation can select a project. Reject linked roots and
    // entries before listening. Nested preview workers inherit the project cwd.
    const {openProjectSources} = await import('./sources.js');
    const names = openProjectSources({directory:arg}).list();
    if (!names.includes(relative(arg,sourceEntry(arg)).split(sep).join('/')))
      throw Error('Web Studio requires an ordinary src/app entry in the trusted project.');
    studioDirectory = realpathSync(arg);
    process.chdir(studioDirectory);
  }
  const watch=!studio && !sqlite && !flags['no-watch'];
  const server = await startServer({
    studioDirectory,
    audio:flags.audio ? await browserAudio(entry) : undefined,
    apps:flags.examples ? gallery : [app],
    debug:flags.debug, hot:flags.hot, host:flags.host, port:Number(flags.port ?? 3000), watch, inspect:flags.inspect, size:flags.size,
    project:flags.examples || studio ? root : process.cwd(), reader:studio || flags.reader, locale,
    allowedHost:process.env.CODEX_PREVIEW_HOST,
  });
  console.log('TAF '+manifest.version+'   '+server.url);
  if (studioDirectory) console.warn('Trusted Web Studio. Local previews run with your OS permissions. Keep this URL private.');
  console.log(flags.hot ? 'Staging checked edits. Compatible views keep their state.' : watch ? 'Watching source files. Each save restarts the app.' : 'Live reload is off.');
  if (flags.host === '0.0.0.0') console.warn('Listening on all interfaces. Use a trusted network only.');
  for (const event of ['SIGTERM','SIGINT']) process.once(event,() => server.close());
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
