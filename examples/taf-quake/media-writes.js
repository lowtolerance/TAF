// A little-endian length, with the high bit marking a JSON status message.
// Unlike a WebSocket message, a fetch chunk can end in the middle of any field.
export const maxOutput=2*1024*1024;
export function streamParser(receive){
  const header=new Uint8Array(4),view=new DataView(header.buffer);
  const decoder=new TextDecoder();
  let used=0,body,text;
  return chunk=>{
    let pos=0;
    while(pos<chunk.length){
      const target=body??header;
      const count=Math.min(target.length-used,chunk.length-pos);
      target.set(chunk.subarray(pos,pos+count),used);
      pos+=count;
      used+=count;
      if(used!==target.length)continue;
      used=0;
      if(body){
        receive(text?decoder.decode(body):body.buffer);
        body=undefined;
      } else {
        const word=view.getUint32(0,true),length=word&0x7fffffff;
        if(!length || length>maxOutput)throw RangeError('Invalid output size');
        text=word>=0x80000000;
        body=new Uint8Array(length);
      }
    }
  };
}
