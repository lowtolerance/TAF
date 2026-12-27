// Host-only protocol attachment. No second transport reader.
export const controlPort = Symbol('controlPort');

// Empty C;L replies have no request id. Give one subsystem the wire at a time.
const listings=new WeakMap();
export async function cacheQuery(session,run) {
  const previous=listings.get(session);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  listings.set(session,gate);
  try {
    if (previous) await previous;
    if (!session.closed && !session.transferring) return await run();
  } finally {
    release();
    if (listings.get(session)===gate) listings.delete(session);
  }
}
