import {deflateSync} from 'node:zlib'
export const probe='\x1b[>q'
export const advertised=s=>/^\x1bP>\|[ -~]* IDX1(?: [ -~]*)?\x1b\\$/.test(s)
const area=64000
function field(n){
  if(!Number.isInteger(n)||n<1||n>65535)throw RangeError('placement or ID')
  return n
}
export function wrap(payload,{id=1,cols=80,rows=25}={}){
  const body=deflateSync(payload,{level:1}).toString('base64')
  let header='a=T,i='+field(id)+',C=1,f=1001,o=z,s=320,v=200,c='+field(cols)+',r='+field(rows)+','
  let out=''
  for(let i=0;i<body.length;i+=4096){
    out+='\x1b_G'+header+'q=2,m='+(i+4096<body.length?1:0)+';'+body.slice(i,i+4096)+'\x1b\\'
    header=''
  }
  return out
}
// One encoder per image per session. Commit only after ordered enqueue.
export class Encoder {
  #prev
  #epoch=0
  #placement
  constructor(placement={}){this.#placement={...placement}}
  reset(){this.#prev=undefined;this.#epoch++}
  prepare(rgb,indices,{key=false,offsets=[0,-1,1,-16,16,-320,320]}={}){
    const colors=Buffer.from(rgb), pixels=Buffer.from(indices)
    if(colors.length!==768||pixels.length!==area)throw RangeError('IDX1 frame size')
    if(offsets.length>64||offsets.some(d=>!Number.isInteger(d)||Math.abs(d)>32767))throw RangeError('offset')
    const old=this.#prev, epoch=this.#epoch
    const seq=key||!old||old.seq===29?0:old.seq+1
    const flags=seq?Number(!old.colors.equals(colors))+2*Number(!old.pixels.equals(pixels)):0
    const parts=[Buffer.from(seq?[seq,flags]:[0])]
    if(!seq||flags&1)parts.push(colors)
    if(!seq)parts.push(pixels)
    else if(flags&2){
      const vectors=Buffer.alloc(520), residual=Buffer.alloc(area)
      let k=0
      for(let y=0;y<200;y+=16)for(let x=0;x<320;x+=16){
        const start=y*320+x,end=start+320*(Math.min(16,200-y)-1)+16
        let best=-32768,hits=0
        for(const d of offsets){
          if(start+d<0||end+d>area)continue
          let score=0
          for(let j=start;j<end;j+=320)for(let i=j;i<j+16;i++)
            score+=Number(pixels[i]===old.pixels[i+d])
          if(score>hits){hits=score;best=d}
        }
        vectors.writeInt16LE(best,k);k+=2
        for(let j=start;j<end;j+=320)for(let i=j;i<j+16;i++){
          const v=pixels[i],p=old.pixels[i+best]
          residual[i]=best===-32768?v:v===p?0:v+(v<p)
        }
      }
      parts.push(vectors,residual)
    }
    const wire=wrap(Buffer.concat(parts),this.#placement)
    return {wire,seq,commit:()=>{
      if(epoch!==this.#epoch)throw Error('stale candidate')
      this.#prev={seq,colors,pixels};this.#epoch++
    }}
  }
}
