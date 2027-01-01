import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {nearest16} from '../term/caps.js';

const magic = Buffer.from([137,80,78,71,13,10,26,10]);
const channels = [1,0,3,1,2,0,4];
const colors = ['black','red','green','brown','blue','magenta','cyan','gray',
  'dark gray','light red','light green','yellow','light blue','pink','light cyan','white'];

function invalid() { throw new TypeError('Invalid or unsupported image'); }
function dimensions(w,h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 || w>4096 || h>4096 ||
      w*h>1024*1024) invalid();
}

function paeth(a,b,c) {
  const x=Math.abs(b-c), y=Math.abs(a-c), z=Math.abs(a+b-2*c);
  return x<=y && x<=z ? a : y<=z ? b : c;
}

function unfilter(parts,width,height,bpp) {
  const stride = width*bpp+1;
  const bytes = Buffer.concat(parts);
  const limit = height*stride;
  let inflated;
  try { inflated=inflateSync(bytes,{maxOutputLength:limit,info:true}); }
  catch { invalid(); }
  const {buffer,engine} = inflated;
  if (buffer.length!==limit || engine.bytesWritten!==bytes.length) invalid();
  for (let row=0;row<limit;row+=stride) {
    const filter = buffer[row];
    if (filter>4) invalid();
    if (!filter) continue;
    for (let i=row+1;i<row+stride;i++) {
      const a = i>row+bpp ? buffer[i-bpp] : 0;
      const b = row ? buffer[i-stride] : 0;
      const c = row && i>row+bpp ? buffer[i-stride-bpp] : 0;
      buffer[i] += filter===1 ? a : filter===2 ? b : filter===3 ? (a+b)>>1 : paeth(a,b,c);
    }
  }
  return buffer;
}

function readPNG(source) {
  if (source.length>5*1024*1024) invalid();
  const bytes = Buffer.from(source);
  if (!bytes.subarray(0,8).equals(magic)) invalid();
  let width,height,type,palette,alpha,closed=false;
  const parts = [];
  for (let pos=8,count=0;pos+12<=bytes.length;) {
    const size = bytes.readUInt32BE(pos);
    const tag = bytes.toString('latin1',pos+4,pos+8);
    const end = pos+8+size;
    if (++count>4096 || end+4>bytes.length || !/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(tag) ||
        crc32(bytes.subarray(pos+4,end))!==bytes.readUInt32BE(end)) invalid();
    const data = bytes.subarray(pos+8,end);
    pos = end+4;
    if (parts.length && tag!=='IDAT') closed=true;
    if (count===1) {
      if (tag!=='IHDR' || size!==13) invalid();
      width=data.readUInt32BE(0);
      height=data.readUInt32BE(4);
      dimensions(width,height);
      type=data[9];
      if (data[8]!==8 || !channels[type] || data[10] || data[11] || data[12]) invalid();
    } else if (tag==='PLTE') {
      if (palette || alpha || parts.length || type===0 || type===4 || !size || size>768 || size%3) invalid();
      palette=data;
    } else if (tag==='tRNS') {
      if (alpha || parts.length || type>3) invalid();
      if (type===3) {
        if (!palette || !size || size>palette.length/3) invalid();
      } else if (size!==2*channels[type] || data[0] || data[2] || data[4]) invalid();
      alpha=data;
    } else if (tag==='IDAT') {
      if (closed || (type===3 && !palette)) invalid();
      parts.push(data);
    } else if (tag==='IEND') {
      if (!parts.length || size || pos!==bytes.length) invalid();
      const bpp=channels[type];
      return {width,height,type,palette,alpha,bpp,data:unfilter(parts,width,height,bpp),filtered:true};
    } else if (tag[0]<'a' || ['acTL','fcTL','fdAT'].includes(tag)) invalid();
    // Discard ancillary metadata, including compressed text, without expanding it.
  }
  invalid();
}

function pixels(input) {
  if (input instanceof Uint8Array) return readPNG(input);
  if (!input || typeof input!=='object') invalid();
  const {width,height,rgba}=input;
  dimensions(width,height);
  if (!(rgba instanceof Uint8Array) || rgba.length!==width*height*4) invalid();
  return {width,height,type:6,bpp:4,data:rgba,filtered:false};
}

function chunk(tag,bytes) {
  const result=Buffer.alloc(12+bytes.length);
  result.writeUInt32BE(bytes.length);
  result.write(tag,4);
  result.set(bytes,8);
  result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
  return result;
}

// Rebuild the file from visible pixels. Never pass the original attachment,
// private metadata or RGB values hidden under a transparent pixel to a model.
function encode(width,height,rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height,4);
  header[8]=8;
  header[9]=2;
  return new Uint8Array(Buffer.concat([magic,chunk('IHDR',header),
    chunk('IDAT',deflateSync(rgb)),chunk('IEND',Buffer.alloc(0))]));
}

function thumbnail(width,height,rgb) {
  const scale = Math.min(36/width,16/height);
  const cols = Math.max(1,Math.round(width*scale));
  const rows = Math.max(1,Math.round(height*scale/2));
  return {cols,rows,cells:sample(width,height,rgb,cols,rows),
    halves:sample(width,height,rgb,cols,rows*2)};
}

function sample(width,height,rgb,cols,rows) {
  const cells = new Uint8Array(cols*rows);
  for (let row=0;row<rows;row++) {
    const y0 = Math.floor(row*height/rows);
    const y1 = Math.max(y0+1,Math.floor((row+1)*height/rows));
    for (let col=0;col<cols;col++) {
      const x0 = Math.floor(col*width/cols);
      const x1 = Math.max(x0+1,Math.floor((col+1)*width/cols));
      const count=(x1-x0)*(y1-y0);
      let r=0,g=0,b=0;
      for (let y=y0;y<y1;y++) {
        let i=y*(width*3+1)+1+x0*3;
        for (let x=x0;x<x1;x++) {
          r+=rgb[i++]; g+=rgb[i++]; b+=rgb[i++];
        }
      }
      cells[row*cols+col]=nearest16(Math.round(r/count)<<16 | Math.round(g/count)<<8 | Math.round(b/count));
    }
  }
  return cells;
}

export function inspectImage(input) {
  const {width,height,type,bpp,data,filtered,palette,alpha} = pixels(input);
  // Row filter 0, then RGB. Reuse this buffer for preview and PNG output.
  const rgb = Buffer.alloc((width*3+1)*height);
  let light=0,horizontal=0,vertical=0;
  let p=0,i=0;
  for (let y=0;y<height;y++) {
    if (filtered) p++;
    i++;
    for (let x=0;x<width;x++,p+=bpp) {
      let r=data[p],g=r,b=r,a=255;
      if (type===3) {
        if (3*r>=palette.length) invalid();
        a=alpha?.[r] ?? 255;
        b=palette[3*r+2]; g=palette[3*r+1]; r=palette[3*r];
      } else if (type===0 || type===4) {
        if (type===4) a=data[p+1];
        else if (alpha && r===alpha[1]) a=0;
      } else {
        g=data[p+1]; b=data[p+2];
        if (type===6) a=data[p+3];
        else if (alpha && r===alpha[1] && g===alpha[3] && b===alpha[5]) a=0;
      }
      r=rgb[i++]=Math.round(r*a/255);
      g=rgb[i++]=Math.round(g*a/255);
      b=rgb[i++]=Math.round(b*a/255);
      const luma=(299*r+587*g+114*b)/1000;
      light+=luma;
      horizontal+=Math.sign(2*x+1-width)*luma;
      vertical+=Math.sign(2*y+1-height)*luma;
    }
  }
  const preview=thumbnail(width,height,rgb);
  const counts=new Uint16Array(16);
  for (const cell of preview.halves) counts[cell]++;
  const paletteNames=colors.map((name,i)=>({name,count:counts[i]}))
    .filter(c=>c.count).sort((a,b)=>b.count-a.count).slice(0,3).map(c=>c.name);
  const shape=width===height ? 'square' : width>height ? 'landscape' : 'portrait';
  const average=Math.round(light*100/(255*width*height));
  const where=Math.abs(horizontal)>Math.abs(vertical) ? (horizontal>0?'Right':'Left') : (vertical>0?'Bottom':'Top');
  const contrast=Math.max(Math.abs(horizontal),Math.abs(vertical))>width*height*10;
  const summary=width+'x'+height+' '+shape+'. Mean brightness '+average+'%. Main ANSI preview colors include '+
    paletteNames.join(', ')+'.'+(contrast ? ' '+where+' half is brighter.' : '');
  return {width,height,png:encode(width,height,rgb),summary,preview};
}
