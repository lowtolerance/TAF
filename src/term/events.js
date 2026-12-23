import { StringDecoder } from 'node:string_decoder';
import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import { createKeyDecoder } from '@lowtolerance/taf/term/decoder';
import { parseKeys } from '@lowtolerance/taf/term/input';

const ESC = '\x1b';
const OPEN = ESC + '[200~', CLOSE = ESC + '[201~', SGR = ESC + '[<';

function pointerEvent(report, {cols, rows, revision}) {
  const match = /^\x1b\[<(\d{1,3});(\d{1,3});(\d{1,3})([Mm])$/.exec(report);
  if (!match) return;
  const code = Number(match[1]), col = Number(match[2])-1, row = Number(match[3])-1;
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const button = code & ~28; // Remove Shift, Alt and Ctrl, retaining unsupported bits.
  const release = match[4] === 'm';
  const base = {kind:'pointer', col, row, revision,
    shift:!!(code & 4), alt:!!(code & 8), ctrl:!!(code & 16)};
  if (button <= 2) return {...base, action:release ? 'release' : 'press', button, deltaRows:0};
  if (!release && (button === 64 || button === 65))
    return {...base, action:'wheel', button:null, deltaRows:button === 64 ? -1 : 1};
}

// ADR-01 experiment. Framing only. The caller owns the queue and checks
// revision again at dispatch. This decoder never writes to the terminal.
export function createEventDecoder(emit, getLayout, {
  pointer = 'none', bracketedPaste = false, encoding = 'utf8', escapeMs = 50,
  clock = globalThis, maxPasteBytes = 16384, onReject = () => {},
} = {}) {
  if (!['none','sgr'].includes(pointer) || typeof bracketedPaste !== 'boolean')
    throw TypeError('Invalid input capabilities');
  if (!Number.isInteger(maxPasteBytes) || maxPasteBytes < 1 || maxPasteBytes > 65536)
    throw RangeError('Invalid paste limit');
  const key = value => emit({kind:'key', key:value});
  if (pointer === 'none' && !bracketedPaste)
    return createKeyDecoder(key, {encoding, escapeMs, clock});
  if (!['utf8','cp437'].includes(encoding)) throw TypeError('Invalid encoding');
  if (!Number.isInteger(escapeMs) || escapeMs < 1 || escapeMs > 1000)
    throw RangeError('Invalid Escape delay');

  function layoutNow() {
    const layout = getLayout();
    const {cols, rows, revision} = layout;
    if (!Number.isInteger(cols) || cols < 1 || cols > 300 ||
        !Number.isInteger(rows) || rows < 1 || rows > 120 ||
        !Number.isSafeInteger(revision) || revision < 0) throw RangeError('Invalid layout');
    return layout;
  }

  let decoder, high, afterCR, seq, overflow, revision, timer, paste, expired;
  function cancel() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  }
  function reset() {
    cancel();
    decoder = new StringDecoder('utf8');
    high = seq = '';
    afterCR = overflow = expired = false;
    paste = null;
  }
  reset();

  function finish() {
    cancel();
    const report = seq;
    seq = '';
    if (report === OPEN) {
      paste = {text:'', bytes:0, matched:0, discard:!bracketedPaste};
      // An incomplete paste must never turn its tail into keyboard shortcuts.
      timer = clock.setTimeout(() => {
        timer = undefined;
        paste.timedOut = true;
        paste.discard = true;
        paste.text = '';
        onReject('timeout');
      }, 5000);
    } else if (report.startsWith(SGR)) {
      const layout = layoutNow();
      if (layout.revision !== revision) return onReject('stale');
      const event = pointer === 'sgr' && !overflow && pointerEvent(report, layout);
      if (event) emit(event);
      else onReject('pointer');
    } else {
      key(overflow ? {name:'unknown', seq:report} : parseKeys(report)[0]);
    }
  }

  function literal(ch) {
    const p = paste;
    if (ch === CLOSE[p.matched]) {
      if (++p.matched < CLOSE.length) return;
      cancel();
      paste = null;
      if (p.timedOut) return;
      if (p.discard) return onReject('paste');
      if (layoutNow().revision !== revision) return onReject('stale');
      return emit({kind:'paste', text:p.text, revision});
    }
    // A partial terminator inside the paste is literal. An ESC can immediately
    // begin another terminator, including across two transport writes.
    const part = CLOSE.slice(0, p.matched) + (ch === ESC ? '' : ch);
    p.matched = ch === ESC ? 1 : 0;
    if (p.discard) return;
    p.bytes += Buffer.byteLength(part);
    if (p.bytes > maxPasteBytes) {
      p.text = '';
      p.discard = true;
    } else p.text += part;
  }

  function write(chunk) {
    if (typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) throw TypeError('Invalid input');
    if (chunk.length > 65536) throw RangeError('Input chunk too large');
    let text = high + (typeof chunk === 'string' ? chunk
      : encoding === 'cp437' ? decodeCP437(chunk) : decoder.write(chunk));
    high = '';
    if (/[\uD800-\uDBFF]$/.test(text)) {
      high = text.at(-1);
      text = text.slice(0,-1);
    }
    for (const ch of text) {
      if (paste) { literal(ch); continue; }
      if (afterCR) {
        afterCR = false;
        if (ch === '\n' || ch === '\0') continue;
      }
      if (ch === ESC) {
        expired = false;
        if (seq) finish();
        revision = layoutNow().revision;
        seq = ESC;
        overflow = false;
        timer = clock.setTimeout(() => {
          if (!seq.startsWith(SGR)) return finish();
          seq = '';
          timer = undefined;
          expired = true;
          onReject('timeout');
        }, escapeMs);
        continue;
      }
      // Discard late SGR parameters and terminator, preserving unrelated keys.
      if (expired) {
        if (/[0-9;]/.test(ch)) continue;
        expired = false;
        if (ch === 'm' || ch === 'M') continue;
      }
      if (seq === ESC && ch !== '[' && ch !== 'O') finish();
      if (seq) {
        const prefix = seq === ESC;
        if (seq.length + ch.length <= 32) seq += ch;
        else overflow = true;
        if (seq.startsWith(SGR)) {
          if (/[@-~]/.test(ch)) finish();
        } else if (!prefix && !/[0-9;]/.test(ch)) finish();
      } else {
        afterCR = ch === '\r';
        for (const value of parseKeys(ch)) key(value);
      }
    }
  }
  return {write, reset};
}
