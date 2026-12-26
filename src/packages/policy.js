import {isProxy} from 'node:util/types';
import {check} from './files.js';

const fields = ['allowServices','maxBytes','maxFiles','denyDowngrade','requirePlain','denyStorageChange'];

function services(input) {
  const error = 'Expected allowServices to contain up to 256 unique service names';
  check(!isProxy(input) && Array.isArray(input) && input.length<=256 &&
    Reflect.ownKeys(input).length===input.length+1,error);
  const names = new Set();
  for (let index=0;index<input.length;index++) {
    const item = Object.getOwnPropertyDescriptor(input,index);
    const name = item?.value;
    check(item?.enumerable && typeof name==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(name) &&
      !names.has(name),error);
    names.add(name);
  }
  return Object.freeze([...names].sort());
}

// Read data only, without invoking policy accessors. Produce stable field
// and name order for review and detach the decision from its input object.
function normalize(input) {
  check(input && typeof input==='object' && !isProxy(input) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(input)) &&
    Reflect.ownKeys(input).every(key=>fields.includes(key)), 'Invalid package policy');
  const policy = {};
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(input,key);
    if (!field) continue;
    check(field.enumerable && Object.hasOwn(field,'value'),'Expected a plain package policy');
    let {value} = field;
    if (key==='allowServices') value = services(value);
    else if (key==='maxBytes' || key==='maxFiles')
      check(Number.isSafeInteger(value) && value>=0,'Expected a nonnegative integer for '+key);
    else check(typeof value==='boolean','Expected a boolean for '+key);
    policy[key] = value;
  }
  return Object.freeze(policy);
}

// parseManifest accepts exactly three bounded numeric version components.
function direction(before,after) {
  if (!before) return 'new';
  if (!after) return 'remove';
  const old = before.version.split('.').map(Number);
  const next = after.version.split('.').map(Number);
  for (let i=0;i<3;i++) {
    if (old[i]!==next[i]) return old[i]<next[i] ? 'upgrade' : 'downgrade';
  }
  return 'same';
}

function declaration(manifest,name) {
  if (manifest?.requires.includes(name)) return 'required';
  return manifest?.optional.includes(name) ? 'optional' : 'absent';
}

function permissionsOf(current,candidate) {
  const names = new Set();
  for (const report of [current,candidate]) {
    if (!report) continue;
    for (const name of report.manifest.requires) names.add(name);
    for (const name of report.manifest.optional) names.add(name);
  }
  return Object.freeze([...names].sort().map(service=>Object.freeze({
    service,before:declaration(current?.manifest,service),after:declaration(candidate?.manifest,service),
    wasGranted:current?.grants.includes(service) ?? false,granted:candidate?.grants.includes(service) ?? false,
  })));
}

function pinsOf(before={},after={}) {
  const ids = new Set([...Object.keys(before),...Object.keys(after)]);
  return Object.freeze([...ids].sort().map(id=>Object.freeze({
    id,...Object.hasOwn(before,id) && {before:before[id]},...Object.hasOwn(after,id) && {after:after[id]},
  })));
}

// Inputs are reports for verified archives. This is the operator's policy
// for the proposed release. A launch still requires separate caller grants.
export function evaluatePolicy(candidate,current,inventory,input={}) {
  const policy = normalize(input);
  const before = current?.manifest, after = candidate?.manifest;
  const change = direction(before,after);
  const permissions = permissionsOf(current,candidate);
  const dependencies = pinsOf(before?.dependencies,after?.dependencies);
  const warnings = [], blockers = [];
  if (before && after) {
    if (change==='downgrade') {
      warnings.push('DOWNGRADE');
      if (policy.denyDowngrade) blockers.push('DOWNGRADE_DENIED');
    }
    if (before.storageSchema!==after.storageSchema) {
      warnings.push('STORAGE_CHANGE');
      if (policy.denyStorageChange) blockers.push('STORAGE_CHANGE_DENIED');
    }
    if (before.lifecycle?.policy!==after.lifecycle?.policy) warnings.push('LIFECYCLE_CHANGE');
    if (before.lifecycle?.checkpointSchema!==after.lifecycle?.checkpointSchema) warnings.push('CHECKPOINT_CHANGE');
    if (before.accessibility?.plain && !after.accessibility?.plain) warnings.push('PLAIN_REGRESSION');
    if (before.entry!==after.entry) warnings.push('ENTRY_CHANGE');
    if (permissions.some(p=>p.before!=='required' && p.after==='required')) warnings.push('REQUIRED_INCREASE');
  }
  if (candidate) {
    if (permissions.some(p=>!p.wasGranted && p.granted)) warnings.push('GRANT_INCREASE');
    if (candidate.missing.length) blockers.push('MISSING_GRANT');
    if (policy.allowServices && candidate.grants.some(name=>!policy.allowServices.includes(name)))
      blockers.push('SERVICE_DENIED');
    if (policy.requirePlain && !after.accessibility?.plain) blockers.push('PLAIN_REQUIRED');
    if (policy.maxBytes!==undefined && inventory.bytes>policy.maxBytes) blockers.push('MAX_BYTES');
    if (policy.maxFiles!==undefined && inventory.entries.length>policy.maxFiles) blockers.push('MAX_FILES');
  }
  return Object.freeze({permissions,dependencies,direction:change,
    warnings:Object.freeze(warnings.sort()),blockers:Object.freeze(blockers.sort()),policy});
}
