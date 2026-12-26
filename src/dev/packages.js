import { parseArgs } from 'node:util';
import { createPackageStore, PackageError } from '../packages/store.js';

const usage = [
  'Manage trusted local TAF archives. Supply --store DIR on every command.',
  '  taf packages review FILE --sha256 HEX [--grant SERVICE ...]',
  '  taf packages install FILE --sha256 HEX [--grant SERVICE ...] [--dry-run]',
  '  taf packages list',
  '  taf packages history ID',
  '  taf packages rollback ID --sha256 HEX [--grant SERVICE ...] [--dry-run]',
  '  taf packages remove ID [--dry-run]',
  'Use --target 1.3.0 (default) or --target 1.4.0 (preview) consistently for each store.',
  'Repeat --grant for each approved service. Review and dry runs leave the store untouched.',
  'SHA-256 verifies archive bytes. Confirm the publisher separately.',
].join('\n');

function options(args) {
  const [action,...rest] = args;
  if (!['review','install','list','history','rollback','remove'].includes(action)) throw Error(usage);
  const verified = ['review','install','rollback'].includes(action);
  const changes = ['install','rollback','remove'].includes(action);
  let parsed;
  try {
    parsed = parseArgs({args:rest,allowPositionals:true,tokens:true,options:{
      store:{type:'string'}, target:{type:'string',default:'1.3.0'},
      ...(verified && {sha256:{type:'string'},grant:{type:'string',multiple:true}}),
      ...(changes && {'dry-run':{type:'boolean'}}),
    }});
  } catch {
    // parseArgs errors can echo untrusted flags and their values.
    throw Error(usage);
  }
  const {tokens,positionals,values} = parsed;
  const flags = tokens.filter(t=>t.kind==='option' && t.name!=='grant').map(t=>t.name);
  if (new Set(flags).size!==flags.length) throw Error('Only --grant can be repeated.');
  if (positionals.length!==(action==='list'?0:1)) throw Error(usage);
  const {store:dir,target,grant:grants=[],sha256} = values;
  if (!dir?.trim()) throw Error('Supply a local directory with --store DIR.');
  if (![dir,...positionals].every(value=>value.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(value) &&
      !/^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(value)))
    throw Error('Expected a local path or package ID.');
  const [subject] = positionals;
  if (['history','rollback','remove'].includes(action) &&
      (subject.length>128 || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(subject)))
    throw Error('Supply a dotted package ID such as example.reader.');
  if (!['1.3.0','1.4.0'].includes(target)) throw Error('Choose --target 1.3.0 or --target 1.4.0.');
  if (verified && !/^[\da-f]{64}$/i.test(sha256 ?? ''))
    throw Error('Supply the trusted 64-digit hexadecimal digest with --sha256 HEX.');
  if (new Set(grants).size!==grants.length || grants.some(name=>!/^[a-z][a-z0-9-]{0,47}$/.test(name)))
    throw Error('Supply each service name once using --grant SERVICE.');
  return {action,dir,target,subject,sha256:sha256?.toLowerCase(),grants,dryRun:values['dry-run']===true};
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

export function packageCommand(args) {
  if (!args.length || (args.length===1 && ['--help','-h'].includes(args[0]))) return usage;
  const {action,dir,target,subject,sha256,grants,dryRun} = options(args);
  try {
    const store = createPackageStore(dir,{target});
    const heading = 'TAF '+target+'  ';
    if (action==='list' || action==='history') {
      const current = action==='list';
      const reports = current ? store.list() : store.history(subject);
      const title = current ? 'Active packages' : 'Retained versions, newest first';
      return [heading+title,...(reports.length ? reports.map(describe) : ['None'])].join('\n\n');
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
    return lines.join('\n')+'\n\n'+describe(report);
  } catch (error) {
    // Only the store's controlled diagnostics may reach a terminal. File
    // system and JSON errors can include paths or fragments of archive data.
    if (error instanceof PackageError && /^[ -~]{1,240}$/.test(error.message)) throw error;
    throw Error('Package operation failed. Check the local archive and store permissions.');
  }
}
