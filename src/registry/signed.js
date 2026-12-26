import {check,PackageError,regular} from '../packages/files.js';
import {parseUniqueJSON} from '../services/json.js';
import {normalizeTrust,verifyPublisher} from '../security/publishers.js';
import {openPermissionAudit} from '../security/audit.js';
import {admissions,storeId} from '../security/admission.js';
import {snapshotPath} from './paths.js';

function read(file,limit,kind) {
  try {
    const bytes = regular(snapshotPath(file),limit);
    return parseUniqueJSON(new TextDecoder('utf-8',{fatal:true}).decode(bytes),'Duplicate field');
  } catch { throw new PackageError('Invalid or unavailable '+kind+'. Check local path, encoding, size and fields'); }
}

export function signedOptions({trust,audit,actor},directory,target) {
  if (trust===undefined) {
    check(actor===undefined && audit===undefined,'A publisher trust policy is required for audited registry decisions');
    return {};
  }
  const policy = snapshotPath(trust);
  const loadTrust = ()=>normalizeTrust(read(policy,512*1024,'publisher trust policy'));
  if (actor===undefined && audit===undefined) return {loadTrust};
  check(directory && typeof actor==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(actor) &&
    typeof audit==='string','Signed reviews require an operator ID, store and audit file');
  return {loadTrust,actor,auditPath:snapshotPath(audit),audit:openPermissionAudit(audit),storeId:storeId(directory,target)};
}

export function proofFor(path,result,trust) {
  return verifyPublisher(result,read(path+'.sig.json',4096,'snapshot signature'),trust);
}

export function approved(config,state) {
  if (!config.loadTrust) return;
  check(config.audit,'Use an operator ID and audit file to check signed installations');
  return admissions(state.sources,state.pinned.map(r=>({...r,
    eligible:r.compatible && !r.revoked && !state.ambiguous.has(r.manifest.id+'@'+r.manifest.version)})),
    config.audit,config.storeId);
}

export function writeDecision(config,result,action,outcome,reason) {
  if (!config.audit) return;
  const {candidate,current,reviewId,origin} = result;
  config.audit.record({
    action,outcome,actor:config.actor,storeId:config.storeId,
    app:candidate.manifest.id,version:candidate.manifest.version,sha256:candidate.sha256,
    source:origin.id,publisher:origin.publisher,keyId:origin.proof.keyId,snapshot:origin.sha256,
    trustId:origin.proof.trustId,reviewId,previousGrants:current?.grants ?? [],grants:candidate.grants,
    ...reason && {reason},
  });
}
