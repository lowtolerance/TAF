import {isProxy} from 'node:util/types';
import {check,digest} from './files.js';
import {inventory} from './inventory.js';
import {evaluatePolicy} from './policy.js';

// The operator supplies a request, never a serialized plan to execute.
// Reject ambiguous shapes so a misspelled policy cannot turn into a default.
export function readRequest(input) {
  check(input && typeof input==='object' && !isProxy(input) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(input)),'Expected a package request');
  const request = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input,key);
    check(field.enumerable && Object.hasOwn(field,'value') && typeof key==='string','Expected plain package request fields');
    request[key] = field.value;
  }
  const {action,file,id,grants} = request;
  check(['install','rollback','remove'].includes(action),'Invalid package action');
  const keys = ['action','policy',action==='install' ? 'file' : 'id'];
  if (action!=='remove') keys.push('sha256','grants');
  check(Object.keys(request).every(key=>keys.includes(key)),'Unknown package request field');
  if (action==='install') check(typeof file==='string' && file.trim(),'Expected a local archive path');
  else check(typeof id==='string' && id.length<=128 && id.includes('.') &&
    id.split('.').every(part=>/^[a-z][a-z0-9-]{0,47}$/.test(part)),'Expected a dotted package ID');
  if (grants!==undefined) {
    check(!isProxy(grants) && Array.isArray(grants) && grants.length<=32,'Expected a list of service grants');
    request.grants = Array.from({length:grants.length},(_,i)=>{
      const value = Object.getOwnPropertyDescriptor(grants,i)?.value;
      check(typeof value==='string','Invalid service grant');
      return value;
    });
  }
  return request;
}

// Explain both missing direct dependencies and packages that pin the old
// version. The actual catalog constructor still owns graph validation.
export function conflictsOf(items) {
  const versions = new Map(items.map(({report:{manifest:m}})=>[m.id,m.version]));
  const conflicts = [];
  for (const {report:{manifest:m}} of items) {
    for (const [dependency,expected] of Object.entries(m.dependencies)) {
      const actual = versions.get(dependency);
      if (expected!==actual)
        conflicts.push(Object.freeze({id:m.id,dependency,expected,...actual && {actual}}));
    }
  }
  return Object.freeze(conflicts);
}

// Include verified transitive pins in the review, so clients can enforce
// revocation against the same snapshot the store rechecks under its lock.
function resolvedPins(candidate,items) {
  const byId = new Map(items.map(({report})=>[report.manifest.id,report]));
  const pins = [];
  function visit(report) {
    byId.delete(report.manifest.id);
    for (const [id,version] of Object.entries(report.manifest.dependencies)) {
      const dep = byId.get(id);
      if (dep?.manifest.version!==version) continue;
      pins.push(Object.freeze({id,version,sha256:dep.sha256,size:dep.size,manifest:dep.manifest,grants:dep.grants}));
      visit(dep);
    }
  }
  if (candidate) visit(candidate);
  return Object.freeze(pins);
}

export function reviewPlan({action,target,root,base,prior,retired,release,items,conflicts,policy,blocked}) {
  const reference = prior?.report, candidate = release?.report;
  const files = inventory(release?.files ?? new Map(),prior && inventory(prior.files));
  const assessment = evaluatePolicy(candidate,reference,files,policy);
  const blockers = [...assessment.blockers,...blocked];
  if (conflicts.length) blockers.push('DEPENDENCY_CONFLICT');
  const warnings = [...assessment.warnings,...files.warnings];
  const data = {schema:1,action,target,...reference && (retired ? {retained:reference} : {current:reference}),
    ...candidate && {candidate},
    inventory:files,...assessment,resolved:resolvedPins(candidate,items),conflicts,warnings:Object.freeze(warnings.sort()),
    blockers:Object.freeze(blockers.sort()),ready:blockers.length===0};
  // Bind to the resolved store and exact index, including other apps' grants
  // and retained pins. Neither local paths nor index contents enter the report.
  // This is a freshness check. The operator provides authority independently.
  const reviewId = digest(JSON.stringify(['taf-package-plan-v1',root,base===undefined ? null : digest(base),data]));
  return Object.freeze({...data,reviewId});
}
