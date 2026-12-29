// TAF panel protocol v1. The screen is retained at both ends of a single
// point-to-point link. Only acknowledged bytes are eligible as a delta base.
import {deviceProfile,simulateFrame} from '@lowtolerance/taf/embedded';
import {encodeCP437} from '@lowtolerance/taf/term/cp437';

export const panel=deviceProfile('esp32s3');
const cells=panel.cols*panel.rows;
const controls=['up','down','left','right','select','back','next','previous'];
export const FULL=1, DELTA=2, ACK=3, RESYNC=4, KEY=5;

export function pack(frame) {
  const {ch,fg,bg}=simulateFrame(frame,panel);
  const glyphs=encodeCP437(ch.join(''));
  const grid=Buffer.alloc(cells*2);
  for (let i=0;i<cells;i++) {
    grid[2*i]=glyphs[i];
    grid[2*i+1]=fg[i] | (bg[i]<<4);
  }
  return grid;
}

// CRC-16/CCITT-FALSE over header and payload. Detects transmission errors.
export function crc16(bytes) {
  let crc=0xffff;
  for (const b of bytes) {
    crc^=b<<8;
    for (let bit=0;bit<8;bit++) crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc;
}

export function packet(type,seq,data=Buffer.alloc(0)) {
  const out=Buffer.alloc(10+data.length);
  out.set([84,70,1,type]);
  out.writeUInt16LE(seq,4);
  out.writeUInt16LE(data.length,6);
  out.set(data,8);
  out.writeUInt16LE(crc16(out.subarray(0,-2)),out.length-2);
  return out;
}

// Two unchanged cells cost the same as a new run header. Include short
// gaps when cheaper, but never send a delta larger than the uncompressed grid.
export function encodeGrid(grid,previous,seq) {
  if (!previous) return packet(FULL,seq,grid);
  const out=Buffer.alloc(grid.length);
  let start=-1, last=-1, used=0;
  function append() {
    const count=last-start+1;
    if (used+4+count*2>=out.length) return false;
    out.writeUInt16LE(start,used);
    out.writeUInt16LE(count,used+2);
    grid.copy(out,used+4,2*start,2*(last+1));
    used+=4+count*2;
    return true;
  }
  for (let i=0;i<cells;i++) {
    if (grid.readUInt16LE(2*i)===previous.readUInt16LE(2*i)) continue;
    if (start<0 || i-last>2) {
      if (start>=0 && !append()) return packet(FULL,seq,grid);
      start=i;
    }
    last=i;
  }
  if (start<0) return;
  if (!append()) return packet(FULL,seq,grid);
  return packet(DELTA,seq,out.subarray(0,used));
}

// Device reports are at most 11 bytes. Scan a bounded suffix on bad input
// so a damaged or truncated packet cannot consume the following good one.
export function reports(receive) {
  const bytes=Buffer.alloc(11);
  let used=0;
  return chunk=>{
    for (const byte of chunk) {
      bytes[used++]=byte;
      while (used) {
        if (bytes[0]===84 && (used<2 || bytes[1]===70) && (used<3 || bytes[2]===1)) {
          if (used<8) break;
          const type=bytes[3], size=type===KEY ? 1 : 0;
          if ([ACK,RESYNC,KEY].includes(type) && bytes.readUInt16LE(6)===size) {
            if (used<10+size) break;
            if (crc16(bytes.subarray(0,8+size))===bytes.readUInt16LE(8+size)) {
              const seq=bytes.readUInt16LE(4), key=size ? controls[bytes[8]] : undefined;
              used=0;
              if (!size || key) receive(type,seq,key);
              break;
            }
          }
        }
        bytes.copy(bytes,0,1,used);
        used--;
      }
    }
  };
}
