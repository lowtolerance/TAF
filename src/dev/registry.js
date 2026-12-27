import {parseArgs} from 'node:util';
import {PackageError} from '../packages/store.js';
import {openPermissionAudit} from '../security/audit.js';
import {createRegistry,writeSnapshot} from '../registry/index.js';
import {supportedTarget,version as versionPattern} from '../services/versions.js';
import {describePlan,readPolicy} from './packages.js';

const usage = [
  'Browse offline TAF repositories and review one package at a time.',
  '  taf registry build FILE ARCHIVE... --id ID --publisher ID --visibility private|public',
  '  taf registry list [--search TEXT] [--id ID] [--compatible] [--updates]',
  '  taf registry resolve ID@VERSION --from ID',
  '  taf registry plan ID@VERSION --from ID --store DIR [--grant NAME ...] [--policy FILE]',
  '  taf registry apply <same selection and options> --approve REVIEW_ID',
  '  taf registry audit FILE',
  'Use --json on any command. Build accepts .tgz basenames beside the new snapshot file.',
  'For list, resolve, plan and apply supply --source FILE per snapshot. Add --pin ID=SHA256',
  'to trust an exact snapshot from a verified channel. Repeat --revoke SHA256 to deny archives.',
  'Use --trust FILE to verify each pinned source against its <snapshot>.sig.json sidecar.',
  'For signed plans, changes and resolution with a store, supply --store DIR --actor ID --audit FILE.',
  'Signed reviews append a permission decision. Use audit FILE to check the recorded chain.',
  'Use --target 1.3.0 (default), 1.4.0 or 1.5.0 and --store DIR to compare installed versions.',
  '--updates requires a store. Resolve only suggests an order. Review each change separately.',
  'Verify publishers independently. A digest alone cannot authenticate a publisher.',
].join('\n');

function requireOption(valid,message) {
  if (!valid) throw Object.assign(Error(message),{code:'TAF_OPTIONS'});
}

const name = value => value?.length<=128 && /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(value);
const digest = value => /^[a-f0-9]{64}$/i.test(value);
const field = {type:'string'}, flag = {type:'boolean'}, many = {...field,multiple:true};
function options(action,args) {
  const build = action==='build', list = action==='list', inspect = action==='audit';
  requireOption(build || list || inspect || ['resolve','plan','apply'].includes(action),
    'Choose a registry command. See taf registry --help.');
  const spec = inspect ? {} : build ? {id:field,publisher:field,visibility:field} : {
    source:many,pin:many,revoke:many,target:field,store:field,trust:field,
    ...(list ? {search:field,id:field,compatible:flag,updates:flag} : {from:field,actor:field,audit:field}),
    ...(['plan','apply'].includes(action) && {grant:many,policy:field}),
    ...(action==='apply' && {approve:field}),
  };
  let parsed;
  try { parsed = parseArgs({args,options:{...spec,json:flag},allowPositionals:true,tokens:true}); }
  catch { requireOption(false,'Invalid registry options. See taf registry --help.'); }
  const {values:v,positionals,tokens} = parsed;
  const single = tokens.filter(t=>t.kind==='option' && spec[t.name]!==many).map(t=>t.name);
  requireOption(new Set(single).size===single.length,'Repeat only --source, --pin, --revoke or --grant.');
  const [subject,...archives] = positionals;
  const {source:sources=[],grant:grants=[],store,target='1.3.0',policy,trust,actor,audit} = v;
  const paths = build || inspect ? [subject] : [...sources,store,policy,trust,audit];
  requireOption(paths.every(path=>path===undefined || (path.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(path) &&
    !/^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(path))),'Use local files and directories only.');
  if (inspect) {
    requireOption(positionals.length===1,'Supply one permission audit file.');
    return {subject};
  }
  if (build) {
    requireOption(archives.length && name(v.id) && name(v.publisher) && ['private','public'].includes(v.visibility),
      'Supply a new snapshot file, sibling archive names, dotted --id and --publisher, and --visibility private or public.');
    return {subject,build:{id:v.id,publisher:v.publisher,visibility:v.visibility,archives}};
  }

  requireOption(sources.length && new Set(sources).size===sources.length,'Supply each --source FILE once.');
  requireOption(supportedTarget(target),'Choose --target 1.3.0, 1.4.0 or 1.5.0.');
  requireOption(store || !(v.updates || action==='plan' || action==='apply'),'Supply --store DIR.');
  const pins = Object.create(null);
  for (const pin of v.pin ?? []) {
    const [id,hash,...extra] = pin.split('=');
    requireOption(!extra.length && name(id) && digest(hash) && !Object.hasOwn(pins,id),
      'Supply --pin SOURCE_ID=SHA256 once per trusted source.');
    pins[id] = hash.toLowerCase();
  }
  const revoked = (v.revoke ?? []).map(h=>h.toLowerCase());
  requireOption(revoked.every(digest) && new Set(revoked).size===revoked.length,
    'Supply --revoke SHA256 once per denied archive.');
  const signed = !list && trust!==undefined && (action!=='resolve' || store!==undefined);
  if (signed) requireOption(audit && typeof actor==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(actor),
    'Signed store operations require --actor ID and --audit FILE.');
  else requireOption(audit===undefined && actor===undefined,'Use --actor and --audit with --trust and --store.');
  const config = {sources,pins,revoked,target,...store && {store},...trust && {trust},...signed && {actor,audit}};
  if (list) {
    requireOption(!positionals.length && (v.id===undefined || name(v.id)),'Use --id with a dotted application ID.');
    return {config,query:{...v.id && {id:v.id},...v.search!==undefined && {search:v.search},
      compatibleOnly:!!v.compatible,updatesOnly:!!v.updates}};
  }
  const [id,version,...extra] = (subject ?? '').split('@');
  requireOption(positionals.length===1 && !extra.length && name(id) && name(v.from) && versionPattern.test(version),
    'Supply an exact ID@VERSION and --from SOURCE_ID.');
  requireOption(action!=='apply' || digest(v.approve),'Supply the 64-digit hexadecimal review ID with --approve REVIEW_ID.');
  requireOption(grants.every(g=>/^[a-z][a-z0-9-]{0,47}$/.test(g)) && new Set(grants).size===grants.length,
    'Supply each service name once with --grant NAME.');
  return {config,selection:{id,version,source:v.from},grants,policy,approval:v.approve?.toLowerCase()};
}

function sourceLine({id,publisher,visibility,sha256,pinned,proof}) {
  const status = proof ? 'verified' : 'declared';
  const details = proof ? '\n  Publisher key  '+proof.keyId+'\n  Expires at (epoch ms)  '+proof.expiresAt+
    '\n  Trust SHA-256  '+proof.trustId : '';
  return id+'  '+visibility+'  '+status+' publisher '+publisher+'  '+(pinned ? 'pinned' : 'unpinned')+
    '\n  Snapshot SHA-256  '+sha256+details;
}

function listing({sources,releases},target) {
  const note = sources.every(s=>s.proof) ? 'Publisher signatures verified.' : 'Verify declared publishers independently.';
  const lines = ['TAF '+target+'  '+note,...sources.map(sourceLine),''];
  for (const r of releases) {
    const m = r.manifest;
    const state = [r.compatible ? 'compatible' : 'incompatible',!r.pinned && 'unpinned',r.revoked && 'revoked',
      r.ambiguous && 'ambiguous',r.update && 'update',r.eligible && 'eligible for review'].filter(Boolean);
    lines.push(m.id+'@'+m.version+'  '+JSON.stringify(m.label)+'  from '+r.source,
      '  TAF '+m.taf+'  '+state.join(', ')+(r.installed ? '  installed '+r.installed.version : ''),
      '  Required '+(m.requires.join(', ') || 'none')+'  optional '+(m.optional.join(', ') || 'none'),
      '  Archive SHA-256  '+r.sha256);
  }
  if (!releases.length) lines.push('No matching releases.');
  return lines.join('\n');
}

function resolution({steps,blockers}) {
  const lines = ['Read-only dependency order. Plan and approve each package separately.'];
  for (const b of blockers)
    lines.push('Blocked  '+b.code+'  '+b.id+'@'+b.version+(b.requiredBy ? ' required by '+b.requiredBy : ''));
  for (const step of steps) lines.push(step.id+'@'+step.version+'  from '+step.source+'\n  SHA-256  '+step.sha256);
  if (!steps.length && !blockers.length) lines.push('No changes needed.');
  return lines.join('\n');
}

function describeReview(plan,applied) {
  let details = describePlan(plan,applied);
  if (plan.origin.proof) details = details
    .replace('Read-only plan. No changes made.','Review recorded in the permission audit. Package store unchanged.')
    .replace('SHA-256 verifies archive bytes. Confirm the publisher separately.',
      'Publisher signature verified against operator trust policy.');
  return sourceLine(plan.origin)+'\n'+details;
}

function inspectAudit(file) {
  const entries = openPermissionAudit(file,{maxBytes:16*1024*1024}).read();
  if (!entries.length) throw new PackageError('Expected an existing permission audit with at least one entry.');
  const outcomes = {allowed:0,denied:0,failed:0,committed:0};
  for (const {event} of entries) outcomes[event.outcome]++;
  return {count:entries.length,head:entries.at(-1).hash,outcomes};
}

function auditSummary({count,head,outcomes}) {
  return ['Verified permission audit chain','Entries  '+count,'Head SHA-256  '+head,
    'Allowed  '+outcomes.allowed+'  Denied  '+outcomes.denied+'  Failed  '+outcomes.failed+
      '  Committed  '+outcomes.committed,
    'Compare the head with a separately retained checkpoint.'].join('\n');
}

function execute([action,...args]) {
  if (action===undefined || (!args.length && ['--help','-h'].includes(action))) return {ok:true,text:usage};
  const json = args.includes('--json');
  const format = (data,render,ok=true) => ({ok,text:json ? JSON.stringify({schema:1,ok,...data}) : render()});
  const {subject,build,config,query,selection,grants,policy,approval} = options(action,args);
  if (action==='audit') {
    const audit = inspectAudit(subject);
    return format({audit},()=>auditSummary(audit));
  }
  if (build) {
    const result = writeSnapshot(subject,build);
    return format(result,()=>sourceLine({...result.snapshot,sha256:result.sha256})+
      '\nReleases  '+result.snapshot.releases.length+'\nVerify the publisher before trusting this snapshot.');
  }
  const registry = createRegistry(config);
  if (query) {
    const result = registry.discover(query);
    return format(result,()=>listing(result,config.target));
  }
  if (action==='resolve') {
    const result = registry.resolve(selection);
    return format(result,()=>resolution(result),!result.blockers.length);
  }
  const request = {...selection,grants,...policy && {policy:readPolicy(policy)}};
  const applied = action==='apply';
  const plan = applied ? registry.apply(request,approval) : registry.plan(request);
  return format({plan,applied},()=>describeReview(plan,applied),plan.ready);
}

// Do not echo raw parseArgs, filesystem or JSON errors into a terminal or trace.
export function registryCommand(args) {
  try { return execute(args); }
  catch (error) {
    const committed = error instanceof PackageError && error.code==='TAF_AUDIT_COMMIT';
    const code = error instanceof PackageError && !committed ? 'TAF_REGISTRY' : error.code;
    const known = (committed || ['TAF_REGISTRY','TAF_OPTIONS','TAF_POLICY'].includes(code)) &&
      /^[ -~]{1,240}$/.test(error.message);
    const message = known ? error.message : 'Check the local repository, package and store settings.';
    if (!args.includes('--json')) throw Error(message);
    const report = {schema:1,ok:false,...committed && {applied:true},error:{code:known ? code : 'TAF_REGISTRY',message}};
    return {ok:false,text:JSON.stringify(report)};
  }
}

export function runRegistryCommand(args) {
  const {ok,text} = registryCommand(args);
  if (!ok) process.exitCode = 1;
  console.log(text);
}
