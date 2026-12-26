// Read-only: branches from Git, pull requests from GitHub, TAF pins from each branch's own files.
import {execFileSync} from 'node:child_process';
import {git,mirror} from './workspace.mjs';

function gh(path) {
  const text = execFileSync('gh',['api','--paginate','--slurp',path],{encoding:'utf8',maxBuffer:1 << 27,stdio:['ignore','pipe','pipe']});
  return JSON.parse(text).flat();
}
const attempt = fn => { try { return fn(); } catch { return undefined; } };

export function parsePin(manifest) {
  const spec = manifest?.dependencies?.['@lowtolerance/taf'];
  if (!spec) return undefined;
  const at = spec.split('#')[1];
  return /^[0-9a-f]{40}$/.test(at ?? '') ? {revision:at} : {range:at ?? spec};
}

export function audit({root,registry,sources = {},redactPrivate,say}) {
  const candidate = registry.taf.candidates[registry.lanes.candidate.taf], taf = mirror(root,registry.taf.repository,{source:sources.taf,refresh:true,revision:candidate.revision});
  const known = sha => { try { git(['-C',taf,'cat-file','-e',sha+'^{commit}']); return true; } catch { return false; } };
  const ancestor = (a,b) => { try { git(['-C',taf,'merge-base','--is-ancestor',a,b]); return true; } catch { return false; } };
  function relation(pin) {
    if (!pin?.revision) return 'moves with a version range';
    if (pin.revision === candidate.revision) return 'is the candidate';
    if (!known(pin.revision)) return 'commit not found in TAF';
    const code = attempt(() => git(['-C',taf,'diff','--name-only',pin.revision,candidate.revision,'--','src']).split('\n').filter(Boolean).length);
    const n = attempt(() => Number(git(['-C',taf,'rev-list','--count',pin.revision+'..'+candidate.revision])));
    const files = code ? `${code} source files differ` : 'same source';
    return ancestor(pin.revision,candidate.revision) ? `${n} commits behind, ${files}` : `not on the candidate's history, ${files}`;
  }
  const version = revision => attempt(() => JSON.parse(git(['-C',taf,'show',revision+':package.json'])).version);
  const repositories = [], seen = new Set();
  for (const app of registry.apps) {
    if (seen.has(app.repository)) continue;
    seen.add(app.repository);
    say('Reading '+app.repository);
    const bare = app.repository === registry.taf.repository ? taf : mirror(root,app.repository,{source:sources[app.id],refresh:true});
    const pulls = attempt(() => gh(`repos/${app.repository}/pulls?state=open&per_page=100`)), info = attempt(() => gh(`repos/${app.repository}`))?.[0];
    const show = (ref,path) => attempt(() => JSON.parse(git(['-C',bare,'show',ref+':'+path])));
    const main = info?.default_branch ?? 'main', self = app.repository === registry.taf.repository;
    const list = git(['-C',bare,'for-each-ref','--format=%(refname:short)%09%(objectname)%09%(committerdate:iso-strict)','refs/heads']).split('\n').filter(Boolean).map(line => {
      const [name,sha,date] = line.split('\t');
      let pin;
      if (app.vendoredTaf) { const m = show(sha,app.vendoredTaf+'/manifest.json'); pin = m && {revision:m.revision,version:m.version}; }
      else if (!self) { pin = parsePin(show(sha,(app.directory ? app.directory+'/' : '')+'package.json')); if (pin?.revision) pin.version = version(pin.revision); }
      return {name,sha,date,...(pin && {taf:pin}),...(self && {version:show(sha,'package.json')?.version}),ahead:attempt(() => Number(git(['-C',bare,'rev-list','--count',`refs/heads/${main}..${sha}`]))),pullRequest:pulls?.find(p => p.head.ref === name)?.number};
    }).filter(b => b.name !== 'HEAD');
    const head = list.find(b => b.name === main), groups = new Map();
    for (const {taf:pin} of list) if (pin) { const k = pin.revision ?? pin.range; groups.set(k,{...pin,branches:(groups.get(k)?.branches ?? 0)+1,relation:relation(pin)}); }
    const pkg = show(head.sha,(app.directory ? app.directory+'/' : '')+'package.json') ?? {};
    const entry = {repository:app.repository,visibility:app.visibility,defaultBranch:main,head:head.sha,
      defaultPin:head.taf && {...head.taf,relation:relation(head.taf)},
      pins:[...groups.values()].sort((a,b) => b.branches-a.branches),
      dependencies:['dependencies','optionalDependencies','devDependencies'].flatMap(kind => Object.entries(pkg[kind] ?? {}).map(([name,range]) => ({name,range,kind}))),
      branches:{total:list.length,withPullRequest:pulls ? list.filter(b => b.pullRequest).length : null,mergedIntoDefault:list.filter(b => b.name !== main && b.ahead === 0).length,list},
      pullRequests:pulls ? {open:pulls.length,draft:pulls.filter(p => p.draft).length,list:pulls.map(p => ({number:p.number,title:p.title,head:p.head.ref,base:p.base.ref,sha:p.head.sha,draft:p.draft,updatedAt:p.updated_at,
        checks:attempt(() => { const runs = gh(`repos/${app.repository}/commits/${p.head.sha}/check-runs?per_page=100`).flatMap(r => r.check_runs); const bad = runs.filter(r => !['success','skipped','neutral'].includes(r.conclusion)).length; return !runs.length ? 'none' : bad ? `${bad} of ${runs.length} not passing` : runs.length+' passing'; })}))} : null,
      registryPins:registry.apps.filter(a => a.repository === app.repository).flatMap(a => Object.entries(a.lanes).map(([lane,pin]) => ({app:a.id,lane,ref:pin.ref,revision:pin.revision,refNow:attempt(() => git(['-C',bare,'rev-parse',pin.ref+'^{commit}'])) ?? null}))),
    };
    if (redactPrivate && app.visibility === 'private') {
      entry.withheld = true;
      delete entry.branches.list; delete entry.pullRequests?.list; delete entry.dependencies; delete entry.pins;
    }
    repositories.push(entry);
  }
  return {schema:1,takenAt:new Date().toISOString(),candidate:{id:registry.lanes.candidate.taf,...candidate},repositories};
}
