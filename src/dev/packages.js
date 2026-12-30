import {supportedTarget} from '../services/versions.js';
import { parseArgs } from 'node:util';
import { regular } from '../packages/files.js';
import { createPackageStore, PackageError } from '../packages/store.js';
import { parseUniqueJSON } from '../services/json.js';

const usage = [
  'Manage trusted local TAF archives. Supply --store DIR on every command.',
  '  taf packages plan install FILE --sha256 HEX [--grant SERVICE ...] [--policy FILE] [--json]',
  '  taf packages plan rollback ID --sha256 HEX [--grant SERVICE ...] [--policy FILE] [--json]',
  '  taf packages plan remove ID [--policy FILE] [--json]',
  '  taf packages apply <same action and options> --approve REVIEW_ID',
  'Plan reads local data only. Apply rechecks the plan before writing.',
  '  taf packages review FILE --sha256 HEX [--grant SERVICE ...]',
  '  taf packages install FILE --sha256 HEX [--grant SERVICE ...] [--dry-run]',
  '  taf packages list',
  '  taf packages history ID',
  '  taf packages rollback ID --sha256 HEX [--grant SERVICE ...] [--dry-run]',
  '  taf packages remove ID [--dry-run]',
  'Use --target 1.3.0 (default), 1.4.0 or 1.5.0 consistently for each store.',
  'Repeat --grant for each approved service. Review and dry runs leave the store untouched.',
  'SHA-256 verifies archive bytes. Confirm the publisher separately.',
].join('\n');

function options(args) {
  const mode = ['plan','apply'].includes(args[0]) ? args[0] : undefined;
  const [action,...rest] = mode ? args.slice(1) : args;
  if (!['review','install','list','history','rollback','remove'].includes(action)) throw Error(usage);
  const verified = ['review','install','rollback'].includes(action);
  const changes = ['install','rollback','remove'].includes(action);
  if (mode && !changes) throw Error(usage);
  let parsed;
  try {
    parsed = parseArgs({args:rest,allowPositionals:true,tokens:true,options:{
      store:{type:'string'}, target:{type:'string',default:'1.3.0'},
      ...(verified && {sha256:{type:'string'},grant:{type:'string',multiple:true}}),
      ...(changes && !mode && {'dry-run':{type:'boolean'}}),
      ...(mode && {policy:{type:'string'},json:{type:'boolean'}}),
      ...(mode==='apply' && {approve:{type:'string'}}),
    }});
  } catch {
    // parseArgs errors can echo untrusted flags and their values.
    throw Error(usage);
  }
  const {tokens,positionals,values} = parsed;
  const flags = tokens.filter(t=>t.kind==='option' && t.name!=='grant').map(t=>t.name);
  if (new Set(flags).size!==flags.length) throw Error('Only --grant can be repeated.');
  if (positionals.length!==(action==='list'?0:1)) throw Error(usage);
  const {store:dir,target,grant:grants=[],sha256,policy,approve,json} = values;
  if (!dir?.trim()) throw Error('Supply a local directory with --store DIR.');
  const paths = [dir,...positionals];
  if (policy!==undefined) paths.push(policy);
  if (!paths.every(value=>value.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(value) &&
      !/^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(value)))
    throw Error('Expected a local path or package ID.');
  const [subject] = positionals;
  if (['history','rollback','remove'].includes(action) &&
      (subject.length>128 || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(subject)))
    throw Error('Supply a dotted package ID such as example.reader.');
  if (!supportedTarget(target)) throw Error('Choose --target 1.3.0, 1.4.0 or 1.5.0.');
  if (verified && !/^[\da-f]{64}$/i.test(sha256 ?? ''))
    throw Error('Supply the trusted 64-digit hexadecimal digest with --sha256 HEX.');
  if (mode==='apply' && !/^[\da-f]{64}$/i.test(approve ?? ''))
    throw Error('Supply the 64-digit hexadecimal review ID with --approve REVIEW_ID.');
  if (new Set(grants).size!==grants.length || grants.some(name=>!/^[a-z][a-z0-9-]{0,47}$/.test(name)))
    throw Error('Supply each service name once using --grant SERVICE.');
  return {mode,action,dir,target,subject,sha256:sha256?.toLowerCase(),grants,dryRun:values['dry-run']===true,
    policy,approve:approve?.toLowerCase(),json};
}

const names = list => list.join(', ') || 'none';
function describe({manifest:m,sha256,grants,missing,files,size,previous}) {
  const pins = Object.entries(m.dependencies).map(([id,version])=>id+'@'+version);
  return [
    m.id+'@'+m.version+'  '+m.label,
    '  Entry          '+m.entry+'  (TAF '+m.taf+')',
    '  Archive        '+files+' files, '+size+' bytes compressed',
    '  SHA-256        '+sha256,
    ...(previous && previous!==sha256 ? ['  Previous       '+previous] : []),
    '  Required       '+names(m.requires),
    '  Optional       '+names(m.optional),
    '  Grants         '+names(grants),
    '  Missing        '+names(missing),
    '  Dependencies   '+names(pins),
    '  Actions        '+names(m.actions),
    '  Events         '+names(m.events),
    '  Panels         '+names(m.panels),
  ].join('\n');
}

export function readPolicy(file) {
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(regular(file,8192));
    return parseUniqueJSON(text,'Duplicate policy field');
  } catch {
    throw Object.assign(Error('Expected a regular UTF-8 JSON policy file with unique fields, up to 8 KiB.'),
      {code:'TAF_POLICY'});
  }
}

const permission = (kind,granted) => kind==='absent' ? kind : kind+(granted ? ' granted' : ' withheld');
const version = m => m ? m.id+'@'+m.version : 'none';
const lifecycle = m => m?.lifecycle ? m.lifecycle.policy+
  (m.lifecycle.checkpointSchema ? ' checkpoint '+m.lifecycle.checkpointSchema : '') : 'none';

export function describePlan(plan,applied) {
  const {target,action,direction,current,retained,candidate,inventory,ready,policy} = plan;
  const before = (current ?? retained)?.manifest, after = candidate?.manifest;
  const status = applied ? 'Applied' : ready ? 'Ready for review' : 'Blocked';
  const lines = [
    'TAF '+target+'  '+action+' ('+direction+')  '+status,
    version(current?.manifest)+' -> '+version(after),
    ...(current && candidate ? ['  Active SHA-256 '+current.sha256] : []),
    ...(before && after && before.entry!==after.entry ? ['  Entry change   '+before.entry+' -> '+after.entry] : []),
    ...(retained ? ['Last removed (inactive)  '+version(before),'  SHA-256        '+retained.sha256] : []),
    ...(applied ? [] : ['Read-only plan. No changes made.']),
    'SHA-256 verifies archive bytes. Confirm the publisher separately.',
    '',
    describe(candidate ?? current),
    '  Storage schema '+(before?.storageSchema ?? 'none')+' -> '+(after?.storageSchema ?? 'none'),
    '  Lifecycle      '+lifecycle(before)+' -> '+lifecycle(after),
    '  Plain support  '+(before?.accessibility?.plain ?? 'undeclared')+' -> '+(after?.accessibility?.plain ?? 'undeclared'),
  ];
  if (plan.permissions.length) {
    lines.push('Services');
    for (const p of plan.permissions)
      lines.push('  '+p.service+'  '+permission(p.before,p.wasGranted)+' -> '+permission(p.after,p.granted));
  }
  if (plan.dependencies.length) {
    lines.push('Dependency pins');
    for (const d of plan.dependencies) lines.push('  '+d.id+'  '+(d.before ?? 'none')+' -> '+(d.after ?? 'none'));
  }
  if (plan.resolved.length) {
    lines.push('Verified dependencies including indirect pins');
    for (const d of plan.resolved) lines.push('  '+d.id+'@'+d.version+'  SHA-256  '+d.sha256);
  }
  for (const c of plan.conflicts)
    lines.push('  '+c.id+' needs '+c.dependency+'@'+c.expected+'  found '+(c.actual ?? 'none'));
  if (inventory) {
    lines.push('Files  '+inventory.bytes+' bytes after change');
    let unchanged = 0;
    for (const e of inventory.entries) {
      if (e.change==='unchanged') unchanged++;
      else lines.push('  '+e.change+'  '+e.path+'  '+e.size+' bytes');
    }
    for (const path of inventory.removed) lines.push('  removed  '+path);
    if (unchanged) lines.push('  '+unchanged+' unchanged. Use --json for all file digests.');
  }
  if (Object.keys(policy).length) lines.push('Policy  '+JSON.stringify(policy));
  lines.push('Warnings  '+names(plan.warnings),'Blockers  '+names(plan.blockers));
  if (ready) {
    lines.push('Review ID  '+plan.reviewId);
    if (!applied) lines.push('After approval, repeat with apply and the same options plus --approve REVIEW_ID.');
  }
  return lines.join('\n');
}

function execute(args) {
  if (!args.length || (args.length===1 && ['--help','-h'].includes(args[0]))) return {text:usage,ok:true};
  const {mode,action,dir,target,subject,sha256,grants,dryRun,policy,approve,json} = options(args);
  const rules = policy===undefined ? undefined : readPolicy(policy);
  try {
    const store = createPackageStore(dir,{target});
    if (mode) {
      const request = {action,...(action==='install' ? {file:subject} : {id:subject}),
        ...(action!=='remove' && {sha256,grants}),...(rules!==undefined && {policy:rules})};
      const applied = mode==='apply';
      const plan = applied ? store.apply(request,approve) : store.plan(request);
      const ok = plan.ready;
      return {ok,text:json ? JSON.stringify({schema:1,ok,plan,applied}) : describePlan(plan,applied)};
    }
    const heading = 'TAF '+target+'  ';
    if (action==='list' || action==='history') {
      const current = action==='list';
      const reports = current ? store.list() : store.history(subject);
      const title = current ? 'Active packages' : 'Retained versions, newest first';
      return {text:[heading+title,...(reports.length ? reports.map(describe) : ['None'])].join('\n\n'),ok:true};
    }
    const lines = [];
    let report;
    if (action==='review') {
      report = store.review(subject,{sha256,grants});
      lines.push(heading+'Review only. No package installed or services granted.');
    } else {
      report = action==='remove' ? store.remove(subject,{dryRun}) :
        store[action](subject,{sha256,grants,dryRun});
      const result = {install:'Installed',rollback:'Rolled back',remove:'Removed'};
      lines.push(heading + (dryRun ? 'Dry run for '+action+'. No changes made.' : result[action]));
    }
    if (sha256) lines.push('SHA-256 verifies archive bytes. Confirm the publisher separately.');
    return {text:lines.join('\n')+'\n\n'+describe(report),ok:true};
  } catch (error) {
    // Only the store's controlled diagnostics may reach a terminal. File
    // system and JSON errors can include paths or fragments of archive data.
    if (error instanceof PackageError && /^[ -~]{1,240}$/.test(error.message)) throw error;
    throw new PackageError('Package operation failed. Check the local archive and store permissions.');
  }
}

export function packageCommand(args) {
  return execute(args).text;
}

export function runPackageCommand(args) {
  try {
    const {text,ok} = execute(args);
    if (!ok) process.exitCode = 1;
    console.log(text);
  } catch (error) {
    if (!['plan','apply'].includes(args[0]) || !args.includes('--json')) throw error;
    process.exitCode = 1;
    const code = error instanceof PackageError ? 'TAF_PACKAGE' : error.code==='TAF_POLICY' ? 'TAF_POLICY' : 'TAF_OPTIONS';
    const message = error.message===usage ? 'Invalid package options. See taf packages --help.' : error.message;
    console.log(JSON.stringify({schema:1,ok:false,error:{code,message}}));
  }
}
