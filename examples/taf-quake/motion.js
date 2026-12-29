// Predict each 16 x 16 tile from a nearby offset in the last delivered
// image. An exact match takes symbol zero, all other indices retain order.
// Keep residuals in scanline order so DEFLATE can match across seams.
const raw=-32768;
export const vectorBytes=(w,h)=>2*Math.ceil(w/16)*Math.ceil(h/16);

function hash(frame,i,w) {
  const patch=frame[i]|frame[i+1]<<8|frame[i+w]<<16|frame[i+w+1]<<24;
  return Math.imul(patch,0x327e319d)>>>17;
}

// Inputs are index arrays only (without the 768-byte RGB palette).
export function motionEncode(a,p,w,h,table=new Int32Array(32768)) {
  const n=w*h, stride=Math.ceil(w/16), offset=vectorBytes(w,h);
  const result=new Uint8Array(offset+n);
  const vectors=new DataView(result.buffer);
  // Sparse hashes suggest candidates. Collisions affect ratio only.
  table.fill(-1);
  for(let i=0;i<n-w-1;i+=3) table[hash(p,i,w)]=i;
  let k=0;
  for(let y=0;y<h;y+=16) for(let x=0;x<w;x+=16,k+=2) {
    const cols=Math.min(16,w-x),rows=Math.min(16,h-y);
    const start=x+y*w, end=start+rows*w;
    const left=x?vectors.getInt16(k-2,true):0;
    const above=y?vectors.getInt16(k-2*stride,true):0;
    let best=0, dist=0;
    for(let trial=-3;trial<10;trial++) {
      let d=0;
      if(trial===-2) d=left;
      if(trial===-1) d=above;
      if(trial>=0) {
        if(cols<2||rows<2) break;
        const i=start+((trial*5)&(cols-2))+w*((trial*3)&(rows-2));
        const pos=table[hash(a,i,w)];
        if(pos<0) continue;
        d=pos-i;
      }
      if((trial!==-3 && d===dist)||d<=raw||d>32767||
          start+d<0||end-w+cols+d>n) continue;
      let score=0;
      for(let j=start;j<end;j+=2*w) for(let i=j;i<j+cols;i+=2)
        score+=a[i]===p[i+d];
      if(score>best) {
        dist=d;
        best=score;
        if(best>=cols*rows/4) break;
      }
    }
    if(best<cols*rows*0.095) dist=raw;
    vectors.setInt16(k,dist,true);
    for(let j=start;j<end;j+=w) for(let i=j;i<j+cols;i++) {
      const pred=dist===raw?0:p[i+dist];
      result[i+offset]=(a[i]+(a[i]<pred))*(a[i]!==pred);
    }
  }
  return result;
}

export function motionDecode(data,p,w,h,a=new Uint8Array(w*h)) {
  const offset=vectorBytes(w,h), n=w*h;
  if(data.length!==n+offset||p.length!==n) throw Error('Wrong motion frame length');
  const vectors=new DataView(data.buffer,data.byteOffset,offset);
  if(a.length!==n) throw Error("Wrong motion output length");
  let k=0;
  for(let y=0;y<h;y+=16) for(let x=0;x<w;x+=16,k+=2) {
    const cols=Math.min(16,w-x),rows=Math.min(16,h-y);
    const start=x+y*w,end=start+rows*w;
    const d=vectors.getInt16(k,true);
    if(d!==raw && (start+d<0||end-w+cols+d>n)) throw Error('Invalid motion vector');
    if(d===raw) {
      for(let j=start;j<end;j+=w) for(let i=j;i<j+cols;i++) a[i]=data[i+offset];
      continue;
    }
    for(let j=start;j<end;j+=w) for(let i=j;i<j+cols;i++) {
      const pred=p[i+d], v=data[i+offset];
      // Scalar arithmetic avoids an unpredictable branch on each residual.
      a[i]=v-(v<=pred)+(v===0)*(pred+1);
    }
  }
  return a;
}
