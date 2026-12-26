// Disposable checkouts of exact revisions. Nothing here touches the checkout an app came from.
import {cpSync,existsSync,mkdirSync,readFileSync,realpathSync,rmSync,writeFileSync,renameSync} from 'node:fs';
import {delimiter,dirname,join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {compareVersions,digestFiles,readJson,sha256,walk} from './util.mjs';
import {run} from './proc.mjs';

const win = process.platform === 'win32';
/** Something the environment lacks. Scenarios that meet one are blocked, never failed. */
export class Blocked extends Error {}

export const defaultRoot = () => resolve(process.env.QUALIFY_HOME ?? join(tmpdir(),'taf-qualification'));

const KEEP = ['PATH','Path','LANG','LC_ALL','TERM','SystemRoot','SystemDrive','windir','ComSpec','PATHEXT','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','ProgramFiles','ProgramData','CommonProgramFiles'];
const NETWORK = ['HTTPS_PROXY','https_proxy','NO_PROXY','no_proxy','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE','GIT_SSL_CAINFO','CURL_CA_BUNDLE','REQUESTS_CA_BUNDLE','npm_config_cafile','GIT_TERMINAL_PROMPT'];

/**
 * An allow-list, so tokens, keys and app settings in the caller's environment never reach an app.
 * Home, settings and temporary folders all point inside dir.
 */
export function isolatedEnv(dir,{node,network = false} = {}) {
  const env = {}, home = join(dir,'home'), tmp = join(dir,'tmp');
  for (const name of [...KEEP,...(network ? NETWORK : [])]) if (process.env[name] !== undefined) env[name] = process.env[name];
  for (const d of [home,tmp]) mkdirSync(d,{recursive:true});
  const path = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'PATH';
  if (node) env[path] = dirname(node)+delimiter+(env[path] ?? '');
  Object.assign(env,{HOME:home,USERPROFILE:home,APPDATA:join(home,'AppData','Roaming'),LOCALAPPDATA:join(home,'AppData','Local'),
    XDG_CONFIG_HOME:join(home,'.config'),XDG_DATA_HOME:join(home,'.local','share'),XDG_CACHE_HOME:join(home,'.cache'),
    TMPDIR:tmp,TEMP:tmp,TMP:tmp,TZ:'UTC',NO_COLOR:'1',npm_config_audit:'false',npm_config_fund:'false',npm_config_update_notifier:'false'});
  if (network) {
    if (env.HTTPS_PROXY) env.NODE_USE_ENV_PROXY = '1';
    // Git's own settings hold proxy and certificate paths. App code never sees this environment.
    const config = join(process.env.HOME ?? process.env.USERPROFILE ?? '','.gitconfig');
    if (existsSync(config)) env.GIT_CONFIG_GLOBAL = config;
  } else env.npm_config_offline = 'true';
  return env;
}

// ---- Node and npm
export function npmFor(node) {
  const near = win ? [join(dirname(node),'node_modules','npm','bin','npm-cli.js')] : [join(dirname(node),'..','lib','node_modules','npm','bin','npm-cli.js')];
  const guess = [process.env.npm_execpath,...near];
  for (const dir of (process.env.PATH ?? process.env.Path ?? '').split(delimiter)) {
    guess.push(join(dir,'node_modules','npm','bin','npm-cli.js'));
    if (!win && existsSync(join(dir,'npm'))) try { guess.push(realpathSync(join(dir,'npm'))); } catch { /* dangling link */ }
  }
  const found = guess.find(p => p && /npm-cli\.js$/.test(p) && existsSync(p));
  if (!found) throw new Blocked('npm was not found');
  return found;
}
const versions = new Map();
export function nodeVersion(node) {
  if (!versions.has(node)) versions.set(node,execFileSync(node,['--version'],{encoding:'utf8'}).trim().slice(1));
  return versions.get(node);
}
/** The first offered Node that an app supports. */
export function pickNode(nodes,min) {
  const node = nodes.find(n => compareVersions(nodeVersion(n),min) >= 0);
  if (!node) throw new Blocked(`Needs Node ${min} or newer. Offered: ${nodes.map(nodeVersion).join(', ')}. Add one with --node <path>, or fetch one with "qualify node ${min.split('.')[0]}"`);
  return node;
}
export function command(argv,node) {
  if (argv[0] === 'npm') return [node,[npmFor(node),...argv.slice(1)]];
  if (argv[0] === 'node') return [node,argv.slice(1)];
  throw Error('Commands start with node or npm');
}

// ---- Git
const gitEnv = () => ({...process.env,GIT_TERMINAL_PROMPT:'0',GIT_LFS_SKIP_SMUDGE:'1'});
export function git(args,options = {}) {
  return execFileSync('git',['-c','core.longpaths=true',...args],{encoding:'utf8',env:gitEnv(),stdio:['ignore','pipe','pipe'],maxBuffer:1 << 28,...options}).trim();
}
/** A bare mirror per repository, refreshed only when a revision is not there yet. */
export function mirror(root,repository,{source,revision,refresh = false} = {}) {
  const dir = join(root,'cache','git',sha256(source ?? repository).slice(0,12)+'.git');
  const has = () => { try { git(['-C',dir,'cat-file','-e',revision+'^{commit}']); return true; } catch { return false; } };
  try {
    if (!existsSync(dir)) {
      mkdirSync(dirname(dir),{recursive:true});
      git(['init','-q','--bare',dir]);
      git(['-C',dir,'remote','add','origin',source ? resolve(source) : `https://github.com/${repository}.git`]);
      refresh = true;
    }
    if (refresh || revision && !has()) {
      // A working clone keeps the server's branches apart from its own. Read the server's where it has them.
      const cloned = source && git(['-C',resolve(source),'for-each-ref','--count=1','refs/remotes/origin']);
      const branches = cloned ? ['+refs/remotes/origin/*:refs/heads/*','+refs/heads/*:refs/local/*'] : ['+refs/heads/*:refs/heads/*'];
      git(['-C',dir,'fetch','-q','--prune','origin',...branches,'+refs/tags/*:refs/tags/*']);
    }
    // A pin can outlive its branch. Servers still hand over a commit that is asked for by name.
    if (revision && !has()) git(['-C',dir,'fetch','-q','origin',revision]);
  } catch (error) {
    throw new Blocked(`Could not read ${repository}: ${String(error.stderr || error.message).trim().split('\n').at(-1)}`);
  }
  if (revision && !has()) throw new Blocked(`${repository} no longer has ${revision}`);
  return dir;
}
export function checkout(bare,revision,dir) {
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
  mkdirSync(dirname(dir),{recursive:true});
  git(['-c','core.autocrlf=false','clone','-q','--no-checkout','--config','core.autocrlf=false',bare,dir]);
  git(['-C',dir,'checkout','-q','--detach',revision]);
  const head = git(['-C',dir,'rev-parse','HEAD']);
  if (head !== revision) throw Error(`Checked out ${head}, not ${revision}`);
}

async function must(argv,node,options,what) {
  const [cmd,args] = command(argv,node), r = await run(cmd,args,options);
  if (r.code !== 0) throw new Blocked(`${what} failed: ${r.error ?? (r.timedOut ? 'timed out' : r.output.trim().split('\n').slice(-3).join(' / ').slice(0,300))}`);
  return r;
}

// ---- TAF
/** The exact files npm would publish from a revision, unpacked and checked against the registry digest. */
export async function tafPackage(root,registry,id,node,{source} = {}) {
  const pin = registry.taf.candidates[id], base = join(root,'cache','taf',pin.revision), pkg = join(base,'package'), src = join(base,'source');
  if (!existsSync(pkg)) {
    checkout(mirror(root,registry.taf.repository,{source,revision:pin.revision}),pin.revision,src);
    const [cmd,args] = command(['npm','pack','--dry-run','--json','--ignore-scripts'],node);
    const listed = JSON.parse(execFileSync(cmd,args,{cwd:src,encoding:'utf8',env:isolatedEnv(join(base,'env'),{node}),stdio:['ignore','pipe','ignore'],maxBuffer:1 << 26}));
    const making = pkg+'.new';
    rmSync(making,{recursive:true,force:true});
    for (const {path} of (Array.isArray(listed) ? listed[0] : Object.values(listed)[0]).files) { mkdirSync(dirname(join(making,path)),{recursive:true}); cpSync(join(src,path),join(making,path)); }
    renameSync(making,pkg);
  }
  const digest = digestFiles(pkg), {version} = readJson(join(pkg,'package.json'));
  if (digest !== pin.packageDigest) throw Error(`TAF ${id} does not match its pin. Expected ${pin.packageDigest}, found ${digest}`);
  if (version !== pin.version) throw Error(`TAF ${id} calls itself ${version}`);
  return {dir:pkg,source:src,digest,version,revision:pin.revision};
}

/** Put a TAF into a checkout and report what is really there afterwards. */
function installTaf({method,ws,taf}) {
  const installed = join(ws,'node_modules','@lowtolerance','taf');
  if (method === 'self') {
    const files = walk(join(ws,'src'));
    return {method,version:readJson(join(ws,'package.json')).version,revision:git(['-C',ws,'rev-parse','HEAD']),sourceDigest:digestFiles(join(ws,'src'),files)};
  }
  if (method === 'package') {
    rmSync(installed,{recursive:true,force:true});
    cpSync(taf.dir,installed,{recursive:true});
    if (digestFiles(installed) !== taf.digest) throw Error('The installed TAF is not the candidate');
    return {method,version:taf.version,revision:taf.revision,packageDigest:taf.digest};
  }
  const lock = join(ws,'node_modules','.package-lock.json');
  const resolved = existsSync(lock) ? readJson(lock).packages['node_modules/@lowtolerance/taf']?.resolved?.split('#')[1] : undefined;
  return {method,version:readJson(join(installed,'package.json')).version,revision:resolved ?? null,packageDigest:digestFiles(installed)};
}

// ---- Fixtures: free game files the suites need. Fetched once, checked every time, never committed.
async function installFixture(root,fixture,ws,node,log) {
  const cache = join(root,'cache','fixtures',fixture.id+'-'+sha256(JSON.stringify(fixture)).slice(0,10)), to = join(ws,fixture.path);
  if (!existsSync(cache)) {
    const env = isolatedEnv(join(ws,'..','env'),{node,network:true});
    if (fixture.kind === 'git') {
      const bare = mirror(root,fixture.repository,{revision:fixture.revision});
      checkout(bare,fixture.revision,cache+'.new');
      rmSync(join(cache+'.new','.git'),{recursive:true,force:true,maxRetries:3});
      for (const [name,value] of Object.entries(fixture.write ?? {})) writeFileSync(join(cache+'.new',name),JSON.stringify(value,null,2)+'\n');
    } else {
      await must(fixture.command,node,{cwd:ws,env,log,timeoutMs:300000},'Fetching '+fixture.id);
      cpSync(to,cache+'.new',{recursive:true});
    }
    renameSync(cache+'.new',cache);
  }
  for (const [name,want] of Object.entries(fixture.sha256 ?? {})) {
    if (sha256(readFileSync(join(cache,name))) !== want) throw Error(`Fixture ${fixture.id}/${name} does not match its pin`);
  }
  if (cache !== to) cpSync(cache,to,{recursive:true});
}

/** Build one app in one lane. Resolves to everything a result file needs to identify what ran. */
export async function prepare({root,runDir,registry,app,lane,nodes,sources = {}}) {
  const pin = app.lanes[lane], base = join(runDir,'ws',app.id), ws = join(base,'app'), log = name => join(runDir,'logs',app.id,name+'.log');
  const node = pickNode(nodes,app.node.min), start = performance.now();
  checkout(mirror(root,app.repository,{source:sources[app.id],revision:pin.revision}),pin.revision,ws);
  const cwd = join(ws,app.directory ?? '.');
  const network = {...isolatedEnv(join(base,'env'),{node,network:true}),npm_config_cache:join(root,'cache','npm')};
  const locked = existsSync(join(cwd,'package-lock.json'));
  await must(['npm',locked ? 'ci' : 'install','--ignore-scripts','--no-audit','--no-fund'],node,{cwd,env:network,log:log('install'),timeoutMs:600000},'npm '+(locked ? 'ci' : 'install'));
  const id = registry.lanes[lane].taf;
  const taf = id === 'declared' || pin.taf === 'self' ? null : await tafPackage(root,registry,id,node,{source:sources.taf});
  let used;
  if (pin.taf === 'declared' && app.vendoredTaf) {
    const m = readJson(join(ws,app.vendoredTaf,'manifest.json'));
    used = {method:'declared',version:m.version,revision:m.revision};
  } else if (pin.taf === 'vendor') {
    const target = join(ws,app.vendoredTaf), fresh = join(base,'vendored');
    // Use the app's own reviewed exporter, not a copy of its rules.
    rmSync(fresh,{recursive:true,force:true});
    await must(['node','tools/taf/snapshot.mjs','build','runtime',taf.revision,fresh,taf.source],node,{cwd:ws,env:isolatedEnv(join(base,'env'),{node}),log:log('vendor')},'Vendoring TAF');
    const code = dir => digestFiles(dir,walk(dir,p => p === 'manifest.json')), m = readJson(join(target,'manifest.json'));
    // Same bytes under an older commit id: keep the app's reviewed copy, and say so.
    if (code(fresh) === code(target)) used = {method:'vendor',version:m.version,revision:m.revision,equivalentTo:taf.revision,codeDigest:code(target)};
    else {
      rmSync(target,{recursive:true});
      cpSync(fresh,target,{recursive:true});
      used = {method:'vendor',version:taf.version,revision:taf.revision,codeDigest:code(target)};
      // An upgrade also changes every other place the app records its pin. Do the same here, in this copy only.
      for (const {file,field} of app.tafPins ?? []) { const path = join(ws,file), pin = readJson(path); pin[field] = taf.revision; writeFileSync(path,JSON.stringify(pin,null,2)+'\n'); }
      used.alsoUpdated = (app.tafPins ?? []).map(p => p.file);
    }
  } else used = installTaf({method:pin.taf,ws,taf});
  const want = id === 'declared' ? pin.tafRevision : registry.taf.candidates[id].revision;
  if (want && ![used.revision,used.equivalentTo].includes(want)) throw Error(`Expected TAF ${want}, found ${used.revision}`);
  const fixtures = {};
  for (const f of app.fixtures ?? []) {
    try { await installFixture(root,f,ws,node,log('fixture-'+f.id)); fixtures[f.id] = 'ready'; }
    catch (error) { if (!(error instanceof Blocked)) throw error; fixtures[f.id] = error.message; }
  }
  return {ws,cwd,base,node,log,fixtures,info:{revision:pin.revision,ref:pin.ref,taf:used,locked,node:nodeVersion(node),setupMs:Math.round(performance.now()-start)}};
}
