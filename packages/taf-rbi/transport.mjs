// RBI1 experimental terminal framing. Binary engine packets remain unchanged.
// SPDX-License-Identifier: MIT
import { crc32, deflateSync } from 'node:zlib';

export const probe = '\x1b[>q';
export const advertised = response => /^\x1bP>\|[ -~]* RBI1(?: [ -~]*)?\x1b\\$/.test(response);
const limit = 4 << 20;
function id(n) {
  if (!Number.isInteger(n) || n < 1 || n > 0xffffffff) throw RangeError('Invalid RBI session or sequence');
  return n;
}
function word(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}
function wrap(kind, session, seq, data) {
  const prefix = 'RBI1;' + kind + ';' + id(session) + ';' + seq + ';';
  const sum = crc32(data, crc32(prefix));
  const bytes = Buffer.concat([data, word(sum)]).toString('base64');
  let wire = '';
  for (let i = 0; i < bytes.length; i += 4096)
    wire += '\x1b_' + prefix + (i / 4096) + ';' + Number(i + 4096 < bytes.length) + ';' +
            bytes.slice(i, i + 4096) + '\x1b\\';
  return wire;
}

export function setup(setup, images = [], session = 1) {
  const encode = model => Buffer.from(JSON.stringify(model, (_, v) =>
    ArrayBuffer.isView(v) ? Array.from(v) : v));
  const json = encode({ setup, images });
  if (json.length > limit) throw RangeError('RBI setup exceeds 4 MiB');
  let data = deflateSync(json);
  // Regular palettes often span 32K or 64K entries. First differences
  // recover the exact table without assuming a particular pixel format.
  const colors = setup.colors;
  if (colors?.length >= 512 && colors.length <= 524288 && colors.every(Number.isSafeInteger)) {
    const colorDeltas = Array.from(colors, (c,i) => c - (i ? colors[i-1] : 0));
    const alt = encode({ setup: { ...setup, colors: undefined }, images, colorDeltas });
    if (alt.length <= limit) {
      const packed = deflateSync(alt);
      if (packed.length < data.length) data = packed;
    }
  }
  if (data.length > limit) throw RangeError('RBI compressed setup exceeds 4 MiB');
  return wrap('S', session, 0, data);
}

// Optional state is opaque to the terminal. Only send data this viewer may see.
export function frame(packet, session, seq, state) {
  id(seq);
  if (!(packet instanceof Uint8Array) || packet.length < 2 || packet.length > limit)
    throw RangeError('Invalid RBI packet');
  if (state === undefined) return wrap('F', session, seq, packet);
  const { kind, bytes } = state;
  if ((kind !== 'snapshot' && kind !== 'delta') || !(bytes instanceof Uint8Array) ||
      bytes.length > 65536 || !bytes.length) throw RangeError('Invalid RBI state');
  return wrap(kind === 'snapshot' ? 'K' : 'D', session, seq,
              Buffer.concat([word(bytes.length), bytes, packet]));
}
export const end = session => '\x1b_RBI1;E;' + id(session) + '\x1b\\';
export function reply(s) {
  const m = /^\x1b_RBI1;([AN]);([1-9]\d{0,9});(0|[1-9]\d{0,9})\x1b\\$/.exec(s);
  if (!m || +m[2] > 0xffffffff || +m[3] > 0xffffffff || (m[1] === 'A' && +m[3])) return null;
  return { type: m[1] === 'A' ? 'ready' : 'reset', session: +m[2], sequence: +m[3] };
}
