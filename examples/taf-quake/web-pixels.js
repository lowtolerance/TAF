// Server prefix 1, width and height as uint16 LE, then a zlib stream of
// 256 RGB colours and one byte per pixel. Delay paint until ownership is
// rechecked. Bound decompression before allocating a canvas.
export async function decodePixels(bytes) {
  if(bytes.length<6 || bytes[0]!==1 || bytes.length>524288) throw Error('Invalid frame');
  const width=bytes[1]+256*bytes[2],height=bytes[3]+256*bytes[4];
  if(width<320||width>640||height<200||height>480) throw Error('Invalid resolution');
  const expected=768+width*height;
  const reader=new Blob([bytes.subarray(5)]).stream()
    .pipeThrough(new DecompressionStream('deflate')).getReader();
  const data=new Uint8Array(expected);
  let pos=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      data.set(value,pos);
      pos+=value.length;
    }
  } finally {await reader.cancel();}
  if(pos!==expected) throw Error('Truncated frame');
  return canvas=>{
    if(canvas.width!==width) canvas.width=width;
    if(canvas.height!==height) canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    const image=ctx.createImageData(width,height);
    expand(data,image.data);
    ctx.putImageData(image,0,0);
    Object.assign(canvas.style,{left:'0%',top:'0%',width:'100%',height:'100%',objectFit:'contain'});
    canvas.hidden=false;
  };
}

export function expand(data,rgba) {
  for(let i=768,j=0;i<data.length;i++) {
    const idx=data[i]*3;
    rgba[j++]=data[idx];
    rgba[j++]=data[idx+1];
    rgba[j++]=data[idx+2];
    rgba[j++]=255;
  }
}
