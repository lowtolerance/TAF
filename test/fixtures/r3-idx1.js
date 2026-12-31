// Independent test receiver. Parse one complete wire frame without any sender helpers.
import {inflateSync} from 'node:zlib';

function check(condition, field) {
  if (!condition) throw new Error('Invalid IDX1 ' + field);
}

function unpack(wire) {
  if (wire instanceof Uint8Array) wire = Buffer.from(wire).toString('latin1');
  check(typeof wire === 'string' && wire.length <= 180000, 'wire size');
  const first = /^\x1b_Ga=T,i=([1-9]\d{0,4}),C=1,f=1001,o=z,s=320,v=200,c=([1-9]\d{0,4}),r=([1-9]\d{0,4}),/.exec(wire);
  check(first, 'header');
  const [id,cols,rows] = first.slice(1).map(Number);
  check(Math.max(id,cols,rows) <= 65535, 'placement');

  const chunk = /q=2,m=([01]);([A-Za-z0-9+/]{2,4096}={0,2})\x1b\\/y;
  chunk.lastIndex = first[0].length;
  let text = '', count = 0;
  for (;;) {
    const part = chunk.exec(wire);
    check(part && ++count <= 64 && part[2].length <= 4096 && part[2].length % 4 === 0, 'chunk');
    text += part[2];
    if (part[1] === '0') break;
    check(wire.startsWith('\x1b_G', chunk.lastIndex), 'continuation');
    chunk.lastIndex += 3;
  }
  check(chunk.lastIndex === wire.length, 'trailing data');
  const compressed = Buffer.from(text,'base64');
  check(compressed.length <= 131072 && compressed.toString('base64') === text, 'base64');
  const {buffer,engine} = inflateSync(compressed,{maxOutputLength:65290,info:true});
  check(engine.bytesWritten === compressed.length, 'compressed length');
  return {id,cols,rows,bytes:buffer};
}

// Pass the complete returned state as previous on the next call for this image.
// Build a new frame in isolation so a rejected delta cannot change the reference.
export function decodeIndexed(wire, previous) {
  const {id,cols,rows,bytes} = unpack(wire);
  const seq = bytes[0];
  if (seq === 0) {
    check(bytes.length === 64769, 'key length');
    return {id,cols,rows,seq,flags:0,palette:bytes.subarray(1,769),indices:bytes.subarray(769)};
  }
  check(previous && previous.id === id && previous.cols === cols && previous.rows === rows, 'reference');
  check(seq <= 29 && seq === previous.seq + 1, 'sequence');
  const flags = bytes[1];
  check(flags <= 3, 'flags');
  const offset = (flags & 1) ? 770 : 2;
  check(bytes.length === offset + ((flags & 2) ? 64520 : 0), 'delta length');
  const palette = (flags & 1) ? bytes.subarray(2,770) : previous.palette;
  let indices = previous.indices;
  if (flags & 2) {
    indices = Buffer.alloc(64000);
    for (let i = 0; i < 64000; i++) {
      const tile = Math.floor(i/5120) * 20 + Math.floor((i%320)/16);
      const d = bytes.readInt16LE(offset + tile*2);
      const r = bytes[offset + 520 + i];
      if (d === -32768) indices[i] = r;
      else {
        check(i+d >= 0 && i+d < 64000, 'motion vector');
        const p = previous.indices[i+d];
        indices[i] = r === 0 ? p : r <= p ? r-1 : r;
      }
    }
  }
  return {id,cols,rows,seq,flags,palette,indices};
}
