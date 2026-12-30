#!/usr/bin/env node
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync,writeFileSync} from 'node:fs';
import {basename,dirname,extname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {readProject,writeProject} from '@lowtolerance/taf/game/studio';
import {runApp} from '@lowtolerance/taf/runtime';
import {Disconnected} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {openLocalSession} from '@lowtolerance/taf/term/client';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';

const usage='npm run game-studio -- [--load FILE.json] [--out NEW.json] [--profile ansi|modern] [--mouse sgr|legacy|none] [--plain]';
const limit=256*1024;

function file(name) {
  if (extname(name).toLowerCase()!=='.json' || /[\0-\x1f\x7f]/.test(name) ||
      (process.platform==='win32' && /:/.test(basename(name))))
    throw Error('Choose a .json project file');
  return resolve(name);
}

function readFile(path) {
  const before=lstatSync(path);
  if (!before.isFile()) throw Error('Choose a regular project file');
  const fd=openSync(path,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  try {
    const stat=fstatSync(fd);
    if (!stat.isFile() || stat.dev!==before.dev || stat.ino!==before.ino)
      throw Error('Project file changed while opening');
    if (stat.size>limit) throw Error('Project exceeds 256 KiB');
    // Bound the actual read as well as the size reported at open.
    const bytes=Buffer.alloc(limit+1);
    let end=0;
    while (end<bytes.length) {
      const count=readSync(fd,bytes,end,bytes.length-end,null);
      if (!count) break;
      end+=count;
    }
    if (end>limit) throw Error('Project exceeds 256 KiB');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,end));
    return readProject(text);
  } finally { closeSync(fd); }
}

function exporter(path) {
  const directory=realpathSync(dirname(path));
  const target=join(directory,basename(path));
  if (lstatSync(target,{throwIfNoEntry:false})) throw Error('Choose a new output filename');
  const grant=lstatSync(directory);
  return text=>{
    const data=writeProject(readProject(text));
    const now=lstatSync(directory);
    if (!now.isDirectory() || grant.dev!==now.dev || grant.ino!==now.ino)
      throw Error('Output directory changed');
    // An earlier availability check cannot grant permission to replace a
    // file created after launch. Request exclusive creation at save time.
    writeFileSync(target,data,{flag:'wx',mode:0o600});
  };
}

// Keep paths in the local launcher. The app gets only validated data and
// an optional synchronous callback whose destination it cannot redirect.
export function studioOptions(args) {
  const {values:v,tokens}=parseArgs({args,tokens:true,options:{
    help:{type:'boolean',short:'h'},plain:{type:'boolean',default:false},
    mouse:{type:'string'},profile:{type:'string'},load:{type:'string'},out:{type:'string'},
  }});
  if (v.help) return {help:true};
  const options=tokens.filter(t=>t.kind==='option').map(t=>t.name);
  if (new Set(options).size!==options.length ||
      (v.profile!==undefined && !['ansi','modern'].includes(v.profile)) ||
      (v.mouse!==undefined && !['sgr','legacy','none'].includes(v.mouse))) throw Error(usage);
  return {
    profile:v.profile,mouse:v.mouse,plain:v.plain,
    project:v.load===undefined?undefined:readFile(file(v.load)),
    save:v.out===undefined?undefined:exporter(file(v.out)),
  };
}

async function main() {
  const {help,project,save,profile,mouse,plain}=studioOptions(process.argv.slice(2));
  if (help) return console.log(usage+'\nS saves a session snapshot or creates the new --out file. Q exits.');
  const {studioApp}=await import('../examples/game-studio/app.js');
  const app=studioApp({project,save});
  const terminal=stdioTransport({alternateScreen:!plain,caps:profile && makeCaps(profile)});
  try {
    const session=await openLocalSession(terminal,{mouse,plain});
    await runApp(session,app,{plain});
  } catch (error) {
    if (!(error instanceof Disconnected)) throw error;
  } finally { terminal.close(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  main().catch(error=>{
    console.error(error.message);
    process.exitCode=1;
  });
}
