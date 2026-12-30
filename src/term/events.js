import { StringDecoder } from 'node:string_decoder';
import { decodeCP437 } from './cp437.js';
import { createKeyDecoder } from './decoder.js';
import { kittyKey } from './kitty-keys.js';
import { parseKeys } from './input.js';

const ESC = '\x1b';
const OPEN = ESC + '[200~', CLOSE = ESC + '[201~', SGR = ESC + '[<', LEGACY = ESC + '[M';

function pointerEvent(report, {cols, rows, revision}, lastButton, drag, pixels) {
  let code, col, row, release;
  if (report.startsWith(LEGACY)) {
    // DECSET 1000 sends three octets offset by 32. A release encodes
    // button 3 regardless of which button was pressed.
    code = report.charCodeAt(3)-32;
    col = report.charCodeAt(4)-33;
    row = report.charCodeAt(5)-33;
    if (code < 0) return;
    release = (code & ~28) === 3;
    if (release) code = (code & 28) | lastButton;
  } else {
    const match = /^\x1b\[<(\d{1,3});(\d{1,6});(\d{1,6})([Mm])$/.exec(report);
    if (!match) return;
    code = Number(match[1]);
    col = Number(match[2])-1;
    row = Number(match[3])-1;
    if (pixels) {
      col = Math.floor(col/pixels.width);
      row = Math.floor(row/pixels.height);
    }
    release = match[4] === 'm';
  }
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const button = code & ~28; // Remove Shift, Alt and Ctrl, retaining unsupported bits.
  const base = {kind:'pointer', col, row, revision,
    shift:!!(code & 4), alt:!!(code & 8), ctrl:!!(code & 16)};
  if (button <= 2) return {...base, action:release ? 'release' : 'press', button, deltaRows:0};
  // DECSET 1002. Never turn hover or secondary-button motion into a primary press.
  if (drag && report.startsWith(SGR) && !release && button === 32)
    return {...base, action:'move', button:0, deltaRows:0};
  if (!release && (button === 64 || button === 65))
    return {...base, action:'wheel', button:null, deltaRows:button === 64 ? -1 : 1};
}

// Framing only. The caller owns the queue and checks
// revision again at dispatch. This decoder never writes to the terminal.
export function createEventDecoder(emit, getLayout, {
  keyboard, pixels, pointer = 'none', drag = false, bracketedPaste = false, encoding = 'utf8', escapeMs = 50,
  clock = globalThis, maxPasteBytes = 16384, onReject = () => {},
} = {}) {
  if (!['none','sgr','legacy'].includes(pointer) || typeof bracketedPaste !== 'boolean' ||
      typeof drag !== 'boolean' || (drag && pointer !== 'sgr'))
    throw TypeError('Invalid input capabilities');
  if (!Number.isInteger(maxPasteBytes) || maxPasteBytes < 1 || maxPasteBytes > 65536)
    throw RangeError('Invalid paste limit');
  const key = value => emit({kind:'key', key:value});
  if (!keyboard && pointer === 'none' && !bracketedPaste)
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
  let remaining, lastButton, actionRevision;
  function cancel() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  }
  function reset() {
    cancel();
    decoder = new StringDecoder('utf8');
    high = seq = '';
    afterCR = overflow = expired = false;
    remaining = lastButton = 0;
    paste = null;
  }
  reset();

  function finish() {
    cancel();
    const report = seq;
    seq = '';
    if (keyboard && overflow && /^\x1b\[[\d;:]/.test(report)) return;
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
    } else if (report.startsWith(SGR) || report.startsWith(LEGACY)) {
      const layout = layoutNow();
      if (layout.revision !== revision) return onReject('stale');
      // Clients may understand 1000 but ignore the request for SGR encoding.
      const enabled = pointer === 'sgr' || (pointer === 'legacy' && report.startsWith(LEGACY));
      const event = enabled && !overflow && pointerEvent(report, layout, lastButton, drag, pixels);
      if (!event) return onReject('pointer');
      if (event.action === 'press') lastButton = event.button;
      if (event.action === 'release') lastButton = 0;
      emit(event);
    } else if (keyboard && (actionRevision && /^\x1b\[[\d;:]*[~ABCDHFPQS]$/.test(report) ||
        /^\x1b\[(?:[IO]|[\d;:]*u|[\d;]*:[\d;:]*[@-~])$/.test(report))) {
      const event=kittyKey(report.replace(/^\x1b\[([ABCDHFPQS])$/, '\x1b[1$1'));
      if (event) keyboard.receive(event,actionRevision);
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

  function legacyByte(byte) {
    // An expired report still owns its remaining bytes. A fresh Escape
    // always starts a new sequence, since no valid field can contain it.
    remaining--;
    if (!seq) return;
    if (byte > 255) overflow = true;
    seq += String.fromCharCode(byte);
    if (!remaining) finish();
  }

  function textInput(chunk) {
    let text = high + (typeof chunk === 'string' ? chunk
      : encoding === 'cp437' ? decodeCP437(chunk) : decoder.write(chunk));
    high = '';
    if (/[\uD800-\uDBFF]$/.test(text)) {
      high = text.at(-1);
      text = text.slice(0,-1);
    }
    for (const ch of text) {
      if (paste) { literal(ch); continue; }
      if (remaining && ch !== ESC) { legacyByte(ch.codePointAt(0)); continue; }
      if (afterCR) {
        afterCR = false;
        if (ch === '\n' || ch === '\0') continue;
      }
      if (ch === ESC) {
        expired = false;
        if (remaining) {
          remaining = 0;
          overflow = true;
        }
        if (seq) finish();
        revision = layoutNow().revision;
        actionRevision = keyboard?.revision;
        seq = ESC;
        overflow = false;
        timer = clock.setTimeout(() => {
          if (!remaining && !seq.startsWith(SGR)) return finish();
          seq = '';
          timer = undefined;
          expired = !remaining;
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
        if (seq.length + ch.length <= (keyboard && actionRevision && !seq.startsWith(SGR) ? 512 : 32)) seq += ch;
        else overflow = true;
        if (seq === LEGACY) {
          remaining = 3;
        } else if (seq.startsWith(SGR)) {
          if (/[@-~]/.test(ch)) finish();
        } else if (!prefix && !(keyboard ? /[0-9;:]/ : /[0-9;]/).test(ch)) finish();
      } else {
        afterCR = ch === '\r';
        for (const value of parseKeys(ch)) key(value);
      }
    }
  }

  function write(chunk) {
    if (typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) throw TypeError('Invalid input');
    if (chunk.length > 65536) throw RangeError('Input chunk too large');
    if (typeof chunk === 'string') return textInput(chunk);
    // End text spans at a possible CSI M, including a split prefix. Only the
    // parser can decide whether this is a report or ordinary text in a paste.
    // Never pass legacy coordinates through UTF-8 or CP437 conversion.
    for (let i = 0; i < chunk.length;) {
      if (remaining && chunk[i] !== 27) { legacyByte(chunk[i++]); continue; }
      let m = chunk.indexOf(77, i); // 'M'
      while (m > i && chunk[m-1] !== 91) m = chunk.indexOf(77, m+1); // '['
      const end = m === -1 ? chunk.length : m+1;
      textInput(chunk.subarray(i,end));
      i = end;
    }
  }
  return {write, reset, expireEscape() { if (seq===ESC) finish(); }};
}
