// Carry store text through a terminal connection. JSON escapes every control
// character, and the rest is escaped here, so text typed by a caller can never
// close the string and continue as terminal output. No base64 is needed.
import {apc} from '../term/apc.js';

const PART = 4096, LIMIT = 8*1024*1024;
const ascii = text => text.replace(/[^ -~]/g,c => '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));

export function frameStore(text) {
  const body = ascii(text);
  let out = '';
  for (let i = 0; i === 0 || i < body.length; i += PART)
    out += apc('TAFS1;'+(i+PART < body.length ? 1 : 0)+';'+body.slice(i,i+PART));
  return out;
}

/** Joins the parts again. consume() answers whether a control string was ours. */
export function storeFrames(receive) {
  let held = '';
  return sequence => {
    const m = /^\x1b_TAFS1;([01]);([ -~]*)\x1b\\$/.exec(sequence);
    if (!m) return false;
    held += m[2];
    if (held.length > LIMIT) { held = ''; return true; }
    if (m[1] === '0') { const text = held; held = ''; receive(text); }
    return true;
  };
}
