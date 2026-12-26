// The audit belongs to an operator, never a repository or an application.
// Use the same decision rule for installed dependencies and live callers.
import {digest} from '../packages/files.js';
import {sameDescriptor} from '../registry/resolve.js';

export const storeId = (directory,target)=>digest(JSON.stringify(['taf-store-v1',directory,target]));

export function admissions(sources,releases,audit,store) {
  const origins = new Map(sources.map(source=>[source.id,source]));
  const offers = new Map();
  for (const r of releases) {
    if (!r.eligible) continue;
    offers.set(r.source+'@'+r.sha256,r);
  }
  const receipts = new Map();
  for (const {event} of audit.read()) {
    if (event.action!=='apply' || event.storeId!==store) continue;
    // A crash after write intent, including after the store rename, must
    // leave no launch authority until the operator reconciles the change.
    if (event.outcome==='allowed') receipts.delete(event.app);
    if (event.outcome==='committed') receipts.set(event.app,event);
  }
  return report=>{
    const {manifest:m,sha256,grants} = report;
    const receipt = receipts.get(m.id);
    if (!receipt || !receipt.reviewId || receipt.version!==m.version || receipt.sha256!==sha256 ||
        !receipt.grants || receipt.grants.length!==grants.length ||
        !receipt.grants.every(name=>grants.includes(name))) return;
    const origin = origins.get(receipt.source);
    const release = offers.get(receipt.source+'@'+sha256);
    if (!release || !origin?.proof || receipt.publisher!==origin.publisher ||
        receipt.keyId!==origin.proof.keyId || !sameDescriptor(release,report)) return;
    return {origin,receipt};
  };
}
