#!/usr/bin/env node
import {existsSync,mkdirSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {home,loadRegistry} from '../lib/registry.mjs';
import {defaultRoot,nodeVersion,npmFor,git,mirror} from '../lib/workspace.mjs';
import {mixed,qualify} from '../lib/runner.mjs';
import {auditReport,comparisonReport,report} from '../lib/report.mjs';
import {audit} from '../lib/audit.mjs';
import {compare} from '../lib/compare.mjs';
import {tally} from '../lib/status.mjs';
import {publicCopy} from '../lib/results.mjs';
import {readJson,writeJson} from '../lib/util.mjs';

const HELP = `Usage: node qualification/bin/qualify.mjs <command> [options]

  list                       Apps, pins and scenarios
  check                      Validate the registry and look for branches that moved past their pins
  audit                      Branches, open PRs and TAF pins of every repository
  run                        Run scenarios. All of them, unless narrowed
  mixed <workload>           Several apps at once: a name from workloads/, or a file
  report <results.json>      Write the readable report again
  publish <results.json>     Write public.json and public.md, without measurements from private apps
  compare <old> <new>        Look for p95 regressions between two result files
  node <major or version>    Fetch a Node build from the npm registry, for --node

Options
  --lane <name>              candidate (default) or declared
  --app <id>                 Repeat to choose apps
  --scenario <id>            Repeat to choose scenarios
  --profile <id>             Repeat to choose terminal profiles
  --rounds <n>               Rounds per profile. Default 3, which compare needs
  --seconds <n>              Length of a mixed run
  --node <path>              Offer another Node. Repeat. The first one an app supports is used
  --source <app>=<folder>    Read an app's commits from a local clone. Use taf for the framework
  --out <folder>             Where results go. Default: a new folder under the work folder
  --keep                     Keep the checkouts
  --strict                   Also exit 1 when something was blocked
  --include-private          For audit: write private branch names and titles too

Work folder: ${defaultRoot()} (set QUALIFY_HOME to move it)`;

const {values:o,positionals:[verb,...rest]} = parseArgs({allowPositionals:true,options:{
  lane:{type:'string',default:'candidate'},app:{type:'string',multiple:true},scenario:{type:'string',multiple:true},profile:{type:'string',multiple:true},
  rounds:{type:'string',default:'3'},seconds:{type:'string'},node:{type:'string',multiple:true,default:[]},source:{type:'string',multiple:true,default:[]},
  out:{type:'string'},keep:{type:'boolean'},strict:{type:'boolean'},'include-private':{type:'boolean'},help:{type:'boolean',short:'h'},
}});
const say = text => console.log(text), stop = new AbortController();
const root = defaultRoot();
const whole = (name,value,max) => { const n = Number(value); if (!Number.isInteger(n) || n < 1 || n > max) throw Error(`--${name} must be a whole number from 1 to ${max}`); return n; };

function known(kind,wanted,all) {
  for (const w of wanted ?? []) if (!all.includes(w)) throw Error(`Unknown ${kind} "${w}". Choose from ${all.join(', ')}`);
}
function nodes() {
  const cache = join(root,'cache','node'), exe = process.platform === 'win32' ? 'bin/node.exe' : 'bin/node';
  const fetched = existsSync(cache) ? readdirSync(cache).map(v => join(cache,v,'node_modules',packageName(),exe)).filter(existsSync) : [];
  const list = [...o.node.map(p => resolve(p)),process.execPath,...fetched];
  for (const n of list) if (!existsSync(n)) throw Error('No Node at '+n);
  return list;
}
const packageName = () => ({'win32':'node-win','linux':'node-linux','darwin':'node-bin-darwin'}[process.platform])+'-'+process.arch;

async function main() {
  if (o.help || !verb) return say(HELP);
  if (verb === 'report') {
    const text = report(readJson(rest[0])), to = o.out ?? rest[0].replace(/\.json$/,'.md');
    writeFileSync(to,text);
    return say('Wrote '+to);
  }
  if (verb === 'publish') {
    const copy = publicCopy(readJson(rest[0])), to = o.out ?? join(rest[0],'..','public');
    writeJson(to+'.json',copy);
    writeFileSync(to+'.md',report(copy));
    return say(`Wrote ${to}.json and ${to}.md`);
  }
  if (verb === 'compare') {
    const c = compare(readJson(rest[0]),readJson(rest[1])), text = comparisonReport(c);
    if (o.out) writeFileSync(o.out,text); else say(text);
    process.exitCode = c.regressions.length ? 1 : 0;
    return;
  }
  if (verb === 'node') {
    const want = rest[0];
    if (!/^\d+(\.\d+\.\d+)?$/.test(want ?? '')) throw Error('Give a major version, such as 24, or an exact one');
    const npm = npmFor(process.execPath), name = packageName();
    const found = JSON.parse(execFileSync(process.execPath,[npm,'view',`${name}@${want}`,'version','--json'],{encoding:'utf8'}));
    const version = [].concat(found).at(-1), dir = join(root,'cache','node',version);
    mkdirSync(dir,{recursive:true});
    execFileSync(process.execPath,[npm,'install','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund','--no-save',`${name}@${version}`],{stdio:'ignore'});
    return say('Node '+version+' is ready. Runs will use it where an app needs it.');
  }
  const {registry,profiles} = loadRegistry(), ids = registry.apps.map(a => a.id);
  const sources = Object.fromEntries(o.source.map(s => { const [id,...path] = s.split('='); known('app',[id],ids); return [id,path.join('=')]; }));
  known('lane',[o.lane],Object.keys(registry.lanes)); known('app',o.app,ids); known('profile',o.profile,Object.keys(profiles));
  known('scenario',o.scenario,[...new Set(registry.apps.flatMap(a => a.scenarios.map(s => s.id)))]);
  if (verb === 'list') {
    for (const a of registry.apps) {
      say(`\n${a.name} (${a.id}), Node ${a.node.min}+, maintainer ${a.maintainer ?? 'not assigned'}`);
      for (const [lane,p] of Object.entries(a.lanes)) say(`  ${lane.padEnd(10)} ${p.revision.slice(0,10)} ${p.ref}, TAF ${p.taf}`);
      for (const s of a.scenarios) say(`  - ${s.id.padEnd(20)} ${s.kind.padEnd(8)} ${s.title}`);
    }
    return;
  }
  if (verb === 'check') {
    let moved = 0;
    for (const a of registry.apps) for (const [lane,p] of Object.entries(a.lanes)) {
      const bare = mirror(root,a.repository,{source:sources[a.id] ?? (a.repository === registry.taf.repository ? sources.taf : undefined),revision:p.revision,refresh:true});
      let now; try { now = git(['-C',bare,'rev-parse',p.ref+'^{commit}']); } catch { now = null; }
      if (now !== p.revision) { moved++; say(`${a.name}, ${lane}: ${p.ref} is now ${now?.slice(0,10) ?? 'gone'}, pinned at ${p.revision.slice(0,10)}`); }
    }
    return say(moved ? `${moved} pins are behind their branches. Pins only change by review.` : 'The registry is valid and every pin is the head of its branch.');
  }
  const runDir = resolve(o.out ?? join(root,'runs',new Date().toISOString().replace(/[:.]/g,'-').slice(0,19)+'-'+verb));
  if (verb === 'audit') {
    const a = audit({root,registry,sources,redactPrivate:!o['include-private'],say});
    writeJson(join(runDir,'audit.json'),a);
    writeFileSync(join(runDir,'audit.md'),auditReport(a));
    return say('Wrote '+join(runDir,'audit.md'));
  }
  if (!['run','mixed'].includes(verb)) throw Error(`Unknown command "${verb}"\n\n${HELP}`);
  const shared = {root,runDir,registry,profiles,lane:o.lane,nodes:nodes(),sources,keep:o.keep,say,signal:stop.signal};
  if (existsSync(join(runDir,'results.json'))) throw Error(runDir+' already holds results. Choose another --out');
  // One interrupt stops the programs and still writes the report. A second one leaves at once.
  for (const name of ['SIGINT','SIGTERM']) process.once(name,() => { say('Stopping. Press Ctrl+C again to leave without a report.'); stop.abort(); });
  say('Node offered: '+shared.nodes.map(nodeVersion).join(', '));
  let result;
  if (verb === 'run') result = await qualify({...shared,apps:o.app,scenarios:o.scenario,profileIds:o.profile,rounds:whole('rounds',o.rounds,50)});
  else {
    const file = existsSync(rest[0] ?? '') ? rest[0] : join(home,'workloads',rest[0]+'.json');
    if (!rest[0] || !existsSync(file)) throw Error('Name a workload: '+readdirSync(join(home,'workloads')).map(f => f.replace('.json','')).join(', '));
    const workload = readJson(file);
    for (const p of workload.parts) if (p.profile) known('profile',[p.profile],Object.keys(profiles));
    result = await mixed({...shared,workload,...(o.seconds && {seconds:whole('seconds',o.seconds,604800)})});
  }
  writeFileSync(join(runDir,'report.md'),report(result));
  if (!o.keep) rmSync(join(runDir,'ws'),{recursive:true,force:true,maxRetries:5,retryDelay:200});
  const c = tally(result.apps.flatMap(a => a.scenarios));
  say(`\n${c.passed} passed, ${c.failed} failed, ${c.blocked} blocked, ${c.untested} untested\n${join(runDir,'report.md')}`);
  if (c.failed || o.strict && c.blocked) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 2; });
