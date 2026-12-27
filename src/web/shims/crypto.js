// crypto.randomUUID only exists on secure origins. A page opened from disk
// or plain HTTP still has getRandomValues.
export function randomBytes(size) { return crypto.getRandomValues(new Uint8Array(size)); }
export function randomUUID() {
  const b = randomBytes(16);
  b[6] = b[6]&15|64; b[8] = b[8]&63|128;
  return Array.from(b,(n,i) => ([4,6,8,10].includes(i) ? '-' : '')+n.toString(16).padStart(2,'0')).join('');
}
export default {randomBytes,randomUUID};
