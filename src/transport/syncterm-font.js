import { createHash } from 'node:crypto';
import { presentation } from '../session/presentation.js';
import { controlPort, cacheQuery } from '../session/control-port.js';
import { syncterm } from '../term/apc.js';
import { fontHeight } from '../term/font.js';

const STATE = '\x1b[=1n', LISTING = '\x1b_SyncTERM:C;L\n';
const select = slot => '\x1b[0;' + slot + ' D';
const inactive = Object.freeze({active:false,slot:undefined,dispose() {}});

// Replace the terminal's whole-screen font for this session. The host owns the
// grant, the bytes and the slot. Applications keep drawing ordinary text.
export async function createSyncTermFont(session, {
  granted, fonts, slot = 255, cache = false, timeout = 750,
} = {}) {
  if (granted !== true) return inactive;
  const reportInfo = presentation.get(session)?.clientReport;
  if (reportInfo && (reportInfo.status !== 'complete' || reportInfo.client.source !== 'cterm' ||
      !reportInfo.features.fonts || !reportInfo.features.selectFont)) return inactive;
  const list = fonts instanceof Uint8Array ? [fonts] : [...fonts ?? []];
  const sizes = new Set(list.map(fontHeight));
  if (!list.length || sizes.size !== list.length) throw RangeError('Expected one font per cell height');
  if (!Number.isInteger(slot) || slot < 48 || slot > 255) throw RangeError('Invalid font slot');
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2000) throw RangeError('Invalid font timeout');
  list.forEach((font,i) => { list[i] = Buffer.from(font); });

  let bytes=0, hits=0, changed=false;
  let settle, match, original, active = false, disposed = false;
  const protocol = {
    kind:'font', waiting:false,
    consume(seq) {
      const value = settle && match(seq);
      if (!value) return false;
      settle(value);
      return true;
    },
    // Doors expect the caller's own font. Select it before any raw byte.
    suspend() {
      settle?.();
      if (changed) session.control(Buffer.from(select(original)));
    },
    resume() { if (changed) session.control(Buffer.from(select(slot))); },
  };
  const port = session[controlPort](protocol);
  if (!port) return inactive;

  function dispose() {
    if (disposed) return;
    disposed = true;
    settle?.();
    session.signal.removeEventListener('abort',dispose);
    port.detach();
    if (changed && !session.closed && !session.transferring) session.control(Buffer.from(select(original)));
    active = false;
  }
  session.signal.addEventListener('abort',dispose,{once:true});

  async function ask(query, read) {
    if (disposed || session.transferring) return;
    protocol.waiting = true;
    match = read;
    const reply = new Promise(resolve => { settle = resolve; });
    const timer = setTimeout(() => settle?.(),timeout);
    bytes+=Buffer.byteLength(query);
    if (!port.write(Buffer.from(query))) settle();
    const value = await reply;
    clearTimeout(timer);
    settle = undefined;
    protocol.waiting = false;
    return value;
  }
  // The report follows every earlier command, so it also acts as a barrier.
  const state = (commands = '') => ask(commands + STATE,seq => {
    const m = /^\x1b\[=1;(\d{1,3});(\d{1,3});(\d{1,3});\d{1,3};\d{1,3};\d{1,3}n$/.exec(seq);
    return m && seq.slice(4,-1).split(';').every(n=>Number(n)<=255) && {used:seq.slice(4,-1).split(';').slice(2).map(Number),first:Number(m[1]),result:Number(m[2]),slot:Number(m[3])};
  });

  const before = await state();
  if (!before || slot < before.first) { dispose(); return inactive; }
  original = before.slot;
  // Never overwrite a selected bank or a previously populated slot. A failed
  // selection with the original bank intact establishes an unused destination.
  if (before.used.includes(slot) || !port.budget) { dispose(); return inactive; }
  changed=true;
  const probe=await state(select(slot));
  if (!probe || probe.result===0 || probe.slot!==original || disposed || session.transferring) {
    dispose(); return inactive;
  }
  const upload=commands=>Buffer.byteLength(commands+select(slot)+STATE)<=port.budget
    ? state(commands+select(slot)) : undefined;

  const confirmed = report => report?.result === 0 && report.slot === slot;
  // CTerm documents that SetFont can fill a slot other than its argument. The
  // DCS form names the slot, so use it unless the host opts in to the cache.
  const inline = list.map(font => '\x1bPCTerm:Font:' + slot + ':' + font.toString('base64') + '\x1b\\').join('');
  let report;
  if (cache) {
    let commands = '';
    for (const font of list) {
      const hash = name => createHash(name).update(font).digest('hex');
      const file = 'taf-' + hash('sha256') + '.f' + fontHeight(font);
      // MD5 is only CTerm's listing checksum. The name carries the full identity.
      const listed = await cacheQuery(session,()=>ask(syncterm('C;L;' + file),seq => {
        if (!seq.startsWith(LISTING)) return;
        const body=seq.slice(LISTING.length,-2).trimEnd();
        return (!body || body.split('\t')[0]===file) && seq;
      }));
      if (!listed) { commands = ''; break; }
      if (listed.slice(LISTING.length,-2).trimEnd().toLowerCase()!==file+'\t'+hash('md5'))
        commands += syncterm('C;S;' + file + ';' + font.toString('base64'));
      else hits++;
      commands += syncterm('C;SetFont;' + slot + ';' + file);
    }
    if (commands) report = await upload(commands);
  }
  if (!confirmed(report)) report = await upload(inline);
  if (disposed || !confirmed(report)) {
    // A late selection must not outlive a failed setup.
    dispose();
    return inactive;
  }
  active = true;
  return Object.freeze({get active() { return active; },slot,bytes,cacheHits:hits,dispose});
}
