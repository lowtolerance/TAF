import {crc32, deflateSync} from 'node:zlib';

// Native Kitty updates for one exclusive image. Edit the shown frame in place,
// or copy moved rectangles into a hidden frame, patch it and switch. The
// terminal keeps at most two frames. All pixels are RGB565, as elsewhere.
const st = '\x1b\\', tile = 16;
const red = v => (v >> 11)*255/31, green = v => ((v >> 5)&63)*255/63, blue = v => (v&31)*255/31;

export function chunks(control,bytes,next='') {
  const data = bytes.toString('base64');
  let out = '';
  for (let i=0;i<data.length;i+=4096)
    out += '\x1b_G'+(i ? next : control)+'q=2,m='+Number(i+4096<data.length)+';'+data.slice(i,i+4096)+st;
  return out;
}

const signature = Buffer.from('\x89PNG\r\n\x1a\n','latin1');
function part(name,data) {
  const out = Buffer.alloc(data.length+12);
  out.writeUInt32BE(data.length,0);
  out.write(name,4,'latin1');
  data.copy(out,8);
  out.writeUInt32BE(crc32(out.subarray(4,data.length+8)),data.length+8);
  return out;
}

// At most 256 entries. With a base image, entry 0 is transparent and covers
// every pixel that already matches. Undefined means too many colors.
const slot = new Uint16Array(65536);
function png(pixels,width,x,y,w,h,base) {
  const colors = base ? [0] : [], raw = Buffer.alloc((w+1)*h);
  const first = colors.length;
  let fits = true;
  scan: for (let row=0,o=0;row<h;row++) {
    o++;
    for (let i=(y+row)*width+x,end=i+w;i<end;i++,o++) {
      const v = pixels[i];
      if (base && v===base[i]) continue;
      let n = slot[v];
      if (!n) {
        if (colors.length===256) { fits = false; break scan; }
        colors.push(v);
        n = slot[v] = colors.length;
      }
      raw[o] = n-1;
    }
  }
  for (let i=first;i<colors.length;i++) slot[colors[i]] = 0;
  if (!fits) return;
  const head = Buffer.alloc(13), table = Buffer.alloc(colors.length*3);
  head.writeUInt32BE(w,0);
  head.writeUInt32BE(h,4);
  head[8] = 8;
  head[9] = 3;
  for (const [i,v] of colors.entries()) {
    table[3*i] = red(v);
    table[3*i+1] = green(v);
    table[3*i+2] = blue(v);
  }
  return Buffer.concat([signature,part('IHDR',head),part('PLTE',table),
    ...(base ? [part('tRNS',Buffer.alloc(1))] : []),part('IDAT',deflateSync(raw,{level:1})),part('IEND',Buffer.alloc(0))]);
}

function direct(pixels,width,x,y,w,h,base) {
  const n = base ? 4 : 3, out = Buffer.alloc(w*h*n);
  for (let row=0,o=0;row<h;row++) for (let i=(y+row)*width+x,end=i+w;i<end;i++,o+=n) {
    const v = pixels[i];
    if (base && v===base[i]) continue;
    out[o] = red(v);
    out[o+1] = green(v);
    out[o+2] = blue(v);
    if (base) out[o+3] = 255;
  }
  return deflateSync(out,{level:1});
}

function difference(pixels,base,width,height) {
  let count = 0, left = width, right = -1, top = height, bottom = -1;
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i++) if (pixels[i]!==base[i]) {
    count++;
    if (x<left) left = x;
    if (x>right) right = x;
    if (y<top) top = y;
    bottom = y;
  }
  return {count,x:left,y:top,w:right-left+1,h:bottom-top+1};
}

function patch(id,frame,pixels,base,width,{count,x,y,w,h}) {
  if (!count) return '';
  const control = 'a=f,i='+id+',r='+frame+(x ? ',x='+x : '')+(y ? ',y='+y : '')+',';
  // A nearly full box can be smaller without holes. Otherwise skip that work.
  const sparse = png(pixels,width,x,y,w,h,base);
  const solid = !sparse || count>w*h/2 ? png(pixels,width,x,y,w,h) : undefined;
  const best = sparse && solid ? sparse.length<=solid.length ? sparse : solid : sparse ?? solid;
  if (best) return chunks(control+'f=100,',best,'a=f,');
  const holes = count<w*h/2;
  return chunks(control+'f='+(holes?32:24)+',o=z,s='+w+',v='+h+',',
    direct(pixels,width,x,y,w,h,holes ? base : undefined),'a=f,');
}

const bits = 15;
function hash(p,i,width) {
  return (Math.imul(p[i]|p[i+1]<<16,0x327e319d) ^ Math.imul(p[i+width]|p[i+width+1]<<16,0x9e3779b1)) >>> (32-bits);
}

// Suggest one source offset per tile from sparse 2x2 matches. Score each in
// full, so a collision costs time but can never affect the picture.
function motion(pixels,prior,width,height,table) {
  const across = Math.ceil(width/tile), down = Math.ceil(height/tile);
  const vectors = new Int16Array(across*down*2);
  table.fill(0);
  for (let y=0;y<height-1;y++) for (let x=y%3,i=y*width+x;x<width-1;x+=3,i+=3) table[hash(prior,i,width)] = i+1;
  let found = false;
  for (let ty=0,t=0;ty<down;ty++) for (let tx=0;tx<across;tx++,t++) {
    const x = tx*tile, y = ty*tile, w = Math.min(tile,width-x), h = Math.min(tile,height-y);
    const score = (dx,dy)=>{
      let n = 0;
      for (let row=0;row<h;row++) for (let i=(y+row)*width+x,end=i+w,d=dy*width+dx;i<end;i++)
        if (pixels[i]===prior[i+d]) n++;
      return n;
    };
    let best = score(0,0), bx = 0, by = 0;
    if (best===w*h) continue;
    best += w*h>>2;
    for (let n=0;n<12 && best<w*h;n++) {
      let dx, dy;
      if (n===0) { if (!tx) continue; dx = vectors[2*t-2]; dy = vectors[2*t-1]; }
      else if (n===1) { if (!ty) continue; dx = vectors[2*(t-across)]; dy = vectors[2*(t-across)+1]; }
      else {
        const px = x+(n-2)*7%tile, py = y+(n-2)*11%tile;
        if (px+2>width || py+2>height) continue;
        const at = table[hash(pixels,py*width+px,width)]-1;
        if (at<0) continue;
        dx = at%width-px;
        dy = Math.floor(at/width)-py;
      }
      if (!dx && !dy || dx===bx && dy===by || x+dx<0 || y+dy<0 || x+dx+w>width || y+dy+h>height) continue;
      const s = score(dx,dy);
      if (s>best) { best = s; bx = dx; by = dy; }
    }
    if (bx || by) { vectors[2*t] = bx; vectors[2*t+1] = by; found = true; }
  }
  if (!found) return [];
  // Join neighbours with the same offset into the fewest simple rectangles.
  const moves = [];
  const same = (t,dx,dy)=>vectors[2*t]===dx && vectors[2*t+1]===dy;
  for (let ty=0,t=0;ty<down;ty++) for (let tx=0;tx<across;tx++,t++) {
    const dx = vectors[2*t], dy = vectors[2*t+1];
    if (!dx && !dy) continue;
    let w = 1, h = 1;
    while (tx+w<across && same(t+w,dx,dy)) w++;
    grow: for (;ty+h<down;h++) for (let i=0;i<w;i++) if (!same(t+h*across+i,dx,dy)) break grow;
    for (let j=0;j<h;j++) for (let i=0;i<w;i++) vectors[2*(t+j*across+i)] = vectors[2*(t+j*across+i)+1] = 0;
    const x = tx*tile, y = ty*tile;
    moves.push({x,y,w:Math.min(width-x,w*tile),h:Math.min(height-y,h*tile),dx,dy});
  }
  return moves;
}

// One per accepted image and session. prepare() never changes the reference.
// Commit only once the ordered writer has taken the whole packet.
export function kittyFrames(id) {
  let shown, frame = 1, second = false, geometry, pending, table;
  function reset() { shown = pending = undefined; second = false; frame = 1; }
  function prepare(pixels,width,height,place) {
    const control = 'a=T,i='+id+',p=1,C=1,';
    if (!shown || place!==geometry) {
      const small = png(pixels,width,0,0,width,height);
      pending = {shown:pixels,frame:1,second:false,geometry:place};
      const [,,c,r] = place.split('/');
      const size = 'c='+c+',r='+r+',';
      return {first:true,data:small ? chunks(control+'f=100,'+size,small) :
        chunks(control+'f=24,o=z,s='+width+',v='+height+','+size,direct(pixels,width,0,0,width,height))};
    }
    const change = difference(pixels,shown,width,height);
    pending = {shown:pixels,frame,second,geometry};
    if (!change.count) return {data:''};
    if (change.count>=width*height/8 && width>=tile && height>=tile) {
      const moves = motion(pixels,shown,width,height,table ??= new Int32Array(1<<bits));
      const other = 3-frame, base = moves.length ? shown.slice() : shown;
      let copies = '';
      for (const {x,y,w,h,dx,dy} of moves) {
        // A copy command costs about as much as 100 compressed pixels.
        let gain = -100;
        for (let row=0;row<h;row++) for (let i=(y+row)*width+x,end=i+w,d=dy*width+dx;i<end;i++)
          gain += Number(pixels[i]===shown[i+d])-Number(pixels[i]===shown[i]);
        if (gain<=0) continue;
        for (let row=0;row<h;row++) {
          const i = (y+row)*width+x, from = i+dy*width+dx;
          base.set(shown.subarray(from,from+w),i);
        }
        copies += '\x1b_Ga=c,i='+id+',r='+frame+',c='+other+',C=1,q=2,w='+w+',h='+h+
          ',X='+(x+dx)+',Y='+(y+dy)+',x='+x+',y='+y+st;
      }
      const left = copies ? difference(pixels,base,width,height) : change;
      if (left.count<change.count*.9) {
        pending.frame = other;
        pending.second = true;
        return {data:(second ? '' : '\x1b_Ga=f,i='+id+',c=1,X=1,f=24,s=1,v=1,q=2;AAAA'+st)+
          '\x1b_Ga=c,i='+id+',r='+frame+',c='+other+',C=1,q=2'+st+copies+
          patch(id,other,pixels,base,width,left)+'\x1b_Ga=a,i='+id+',c='+other+',q=2'+st};
      }
    }
    return {data:patch(id,frame,pixels,shown,width,change)};
  }
  return {
    prepare,reset,
    commit() {
      if (!pending) throw Error('No prepared Kitty frame');
      ({shown,frame,second,geometry} = pending);
      pending = undefined;
    },
  };
}
