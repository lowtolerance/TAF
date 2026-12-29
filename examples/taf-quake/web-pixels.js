import {motionDecode,vectorBytes} from './motion.js';

async function inflate(bytes,expected,data=new Uint8Array(expected)) {
  const stream=new DecompressionStream('deflate');
  const writer=stream.writable.getWriter();
  const reader=stream.readable.getReader();
  const wrote=Promise.all([writer.write(bytes),writer.close()]);
  wrote.catch(()=>{});
  let pos=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      data.set(value,pos);
      pos+=value.length;
    }
    await wrote;
  } finally {await reader.cancel();}
  if(pos!==expected) throw Error('Truncated frame');
  return data;
}

// Decode in wire order. A full palette + image resets the sequence. Never
// apply a delta to an older base, even after a resize or a rejected packet.
export const readyLimit=12;

// Only the serial viewer opts into reuse. It can hold readyLimit draws
// plus the frame being decoded. Standalone consumers retain their frames.
export function pixelDecoder({viewer=false}={}) {
  let previous,sequence,residual;
  const ring=[];
  let cursor=0;
  function destination(size){
    if(!viewer)return new Uint8Array(size);
    const slot=cursor;
    cursor=(cursor+1)%(readyLimit+1);
    if(ring[slot]?.length!==size)ring[slot]=new Uint8Array(size);
    return ring[slot];
  }
  return async bytes=>{
    if(bytes.length<3 || bytes.length>524288) throw Error('Invalid frame');
    if(bytes[0]===1) {
      if(bytes.length<6) throw Error('Invalid frame');
      const width=bytes[1]+256*bytes[2],height=bytes[3]+256*bytes[4];
      if(width<320||width>640||height<200||height>480) throw Error('Invalid resolution');
      const indexed=await inflate(bytes.subarray(5),768+width*height);
      sequence=0;
      return previous={width,height,indexed};
    }
    if(bytes[0]!==2) throw Error('Invalid frame');
    if(!previous || bytes[1]!==sequence+1) throw Error('Missing reference');
    const {width,height,indexed:base}=previous;
    const kind=bytes[2];
    let indexed;
    if(kind===0 || kind===3) {
      if(bytes.length!==(kind===0?3:771)) throw Error('Invalid repeat');
      indexed=kind===0?base:base.slice();
      if(kind===3) indexed.set(bytes.subarray(3));
    } else {
      if(kind!==1 && kind!==2) throw Error('Unknown delta');
      const palette=kind===2?768:0;
      const size=palette+width*height+vectorBytes(width,height);
      if(viewer && residual?.length!==size)residual=new Uint8Array(size);
      const data=await inflate(bytes.subarray(3),size,residual);
      indexed=destination(base.length);
      indexed.set((palette?data:base).subarray(0,768));
      motionDecode(data.subarray(palette),base.subarray(768),width,height,indexed.subarray(768));
    }
    sequence=bytes[1];
    return previous={width,height,indexed};
  };
}

const surfaces=new WeakMap();
export async function decodePixels(bytes,decode=pixelDecoder()) {
  const {width,height,indexed:data}=await decode(bytes);
  return canvas=>{
    if(canvas.width!==width) canvas.width=width;
    if(canvas.height!==height) canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    let surface=surfaces.get(canvas);
    if(!surface || surface.image.width!==width || surface.image.height!==height) {
      surface={image:ctx.createImageData(width,height),colors:new Uint32Array(256)};
      surfaces.set(canvas,surface);
    }
    const {image,colors}=surface;
    expand(data,image.data,colors);
    ctx.putImageData(image,0,0);
    if(canvas.hidden || canvas.style.objectFit!=='contain') Object.assign(canvas.style,{left:'0%',top:'0%',width:'100%',height:'100%',objectFit:'contain'});
    if(canvas.hidden) canvas.hidden=false;
  };
}

const littleEndian=new Uint8Array(Uint32Array.of(1).buffer)[0]===1;
export function expand(data,rgba,colors=new Uint32Array(256)) {
  if(littleEndian && !(rgba.byteOffset%4)) {
    for(let i=0,j=0;i<256;i++,j+=3)
      colors[i]=data[j]|data[j+1]<<8|data[j+2]<<16|0xff000000;
    const pixels=new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.byteLength/4);
    for(let i=0;i<pixels.length;i++) pixels[i]=colors[data[i+768]];
    return;
  }
  for(let i=768,j=0;i<data.length;i++) {
    const idx=data[i]*3;
    rgba[j++]=data[idx];
    rgba[j++]=data[idx+1];
    rgba[j++]=data[idx+2];
    rgba[j++]=255;
  }
}
