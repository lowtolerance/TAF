// A four-channel MOD for checking routing. Every fourth row triggers the
// same short noise burst on the next channel. No external samples or songs.
export function channelProbe() {
  const frames = 1536;
  const bytes = new Uint8Array(1084+64*4*4+frames);
  const text = (offset,s) => bytes.set(new TextEncoder().encode(s),offset);
  text(0,'TAF channel check');
  text(20,'Pulse');
  new DataView(bytes.buffer).setUint16(42,frames/2);
  bytes[45] = 56;
  bytes[49] = 1;
  bytes[950] = 1;
  text(1080,'M.K.');
  for (let row=0;row<64;row+=4) {
    const channel = (row/4)%4;
    bytes.set([1,172,16,0],1084+(row*4+channel)*4);
  }
  let random = 428;
  for (let i=0;i<frames;i++) {
    random = (Math.imul(random,1664525)+1013904223)>>>0;
    bytes[1084+1024+i] = Math.round(((random>>>24)-128)*Math.exp(-i/360));
  }
  return bytes;
}

export const sounds = {
  probe:{module:channelProbe(),loop:true,fadeOut:.02},
  test:{synth:{wave:'noise',attack:.003,hold:.04,decay:.16,lowpass:2800},gain:.45},
};
