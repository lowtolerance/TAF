// Immediate-mode pixel art. Simulation, the presentation tier and the choice
// of a text or pixel host belong to the caller.
import {PALETTE16,nearest16} from '../term/caps.js';
import {indexedRGB} from '../term/palette.js';

const sprites = new WeakMap(), maps = new WeakMap();
const integer = (n,min,max) => Number.isInteger(n) && n>=min && n<=max;
const finite = n => Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER;

function ink(value) {
  if (!integer(value,0,0xffffff)) throw RangeError('Expected a packed RGB color');
  return value;
}

function dimensions(w,h) {
  if (!integer(w,1,8192) || !integer(h,1,8192) || w*h>524288)
    throw RangeError('Invalid 2D bitmap dimensions');
}

function asset(store,key) {
  const data = store.get(key);
  if (!data) throw TypeError('Expected a compiled 2D asset');
  return data;
}

// Store a transparent border around the source so the same clipped blit
// handles a one-pixel outline, including on the outermost row or column.
export function createSprite({rows,palette}) {
  if (!Array.isArray(rows) || typeof rows[0]!=='string' || rows[0].length>16384 || !palette)
    throw TypeError('Expected sprite rows and a palette');
  const width = [...rows[0]].length, height = rows.length;
  dimensions(width,height);
  const stride = width+2, data = new Int32Array(stride*(height+2)).fill(-1);
  const neighbors = [-1,1,-stride,stride];
  for (let y=0;y<height;y++) {
    if (typeof rows[y]!=='string' || rows[y].length>2*width) throw TypeError('Invalid sprite row');
    const line = [...rows[y]];
    if (line.length!==width) throw RangeError('Expected equal sprite row widths');
    for (let x=0;x<width;x++) {
      const key = line[x];
      if (key===' ') continue;
      if (!Object.hasOwn(palette,key)) throw TypeError('Missing sprite palette entry');
      const i = (y+1)*stride+x+1;
      data[i] = ink(palette[key]);
      for (const offset of neighbors) if (data[i+offset]===-1) data[i+offset] = -2;
    }
  }
  const sprite = Object.freeze({width,height});
  sprites.set(sprite,{data,stride,width,height});
  return sprite;
}

export function createTilemap({cols,rows,tiles,cells}) {
  if (!integer(cols,1,262144) || !integer(rows,1,262144) || cols*rows>262144 ||
      !Array.isArray(tiles) || !integer(tiles.length,1,256))
    throw RangeError('Invalid tilemap dimensions or tile count');
  const art = Array.from(tiles,tile=>asset(sprites,tile));
  const {width:tileWidth,height:tileHeight} = art[0];
  if (art.some(tile=>tile.width!==tileWidth || tile.height!==tileHeight))
    throw RangeError('Expected equally sized tiles');
  const grid = new Int16Array(cols*rows).fill(-1);
  function tile(index) {
    if (!integer(index,-1,art.length-1)) throw RangeError('Invalid tile index');
    return index;
  }
  if (cells!==undefined) {
    if (cells.length!==grid.length) throw RangeError('Expected one index per tile');
    for (let i=0;i<grid.length;i++) grid[i] = tile(cells[i]);
  }
  const map = Object.freeze({cols,rows,tileWidth,tileHeight,
    set(col,row,index) {
      if (!integer(col,0,cols-1) || !integer(row,0,rows-1)) throw RangeError('Invalid tile coordinates');
      grid[row*cols+col] = tile(index);
    },
  });
  maps.set(map,{grid,art});
  return map;
}

const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(n=>(n-7.5)/16);
const swatches = Uint16Array.from({length:256},(_,i)=>{
  const c = indexedRGB(i,PALETTE16);
  return (c>>8&0xf800) | (c>>5&0x07e0) | (c>>3&31);
});
const cube = v => v<48 ? 0 : v<115 ? 1 : Math.min(5,Math.floor((v-35)/40));
function indexed(r,g,b) {
  const index = 16+36*cube(r)+6*cube(g)+cube(b);
  const v = Math.max(0,Math.min(23,Math.round(((2*r+4*g+3*b)/9-8)/10)));
  const gray = 8+10*v, c = indexedRGB(index,PALETTE16);
  const error = (a,d,e)=>2*(a-r)**2+4*(d-g)**2+3*(e-b)**2;
  return error(gray,gray,gray)<error(c>>16&255,c>>8&255,c&255) ? 232+v : index;
}
const channel = (v,bias)=>v<=0 ? 0 : v>=255 ? 255 : Math.max(0,Math.min(255,Math.round(v+bias)));

export function createRenderer2D({width,height,tier='ansi16',dither=false}) {
  dimensions(width,height);
  if (!['ansi16','indexed256','truecolor','graphics'].includes(tier) || typeof dither!=='boolean')
    throw TypeError('Invalid 2D rendering options');
  const scene = new Uint32Array(width*height), pixels = new Uint16Array(scene.length);
  const frame = Object.freeze({width,height,pixels});
  const classic = tier==='ansi16', limited = classic || tier==='indexed256';
  let cameraX=0, cameraY=0, dx=0, dy=0, lights;
  function project(value,offset) {
    if (!finite(value)) throw RangeError('Invalid drawing coordinate');
    return Math.round(value-offset);
  }
  function blit(tile,x,y,outline,flipX,flipY) {
    const {width:w,height:h,stride,data} = tile, edge = outline===undefined ? 0 : 1;
    const x0 = Math.max(-edge,-x), y0 = Math.max(-edge,-y);
    const x1 = Math.min(w+edge,width-x), y1 = Math.min(h+edge,height-y);
    if (x0>=x1 || y0>=y1) return;
    for (let v=y0;v<y1;v++) {
      let src = (flipY ? h-v : v+1)*stride+(flipX ? w-x0 : x0+1);
      let dest = (y+v)*width+x+x0;
      for (let u=x0;u<x1;u++,dest++,src+=flipX?-1:1) {
        const c = data[src];
        if (c>=0) scene[dest] = c;
        else if (c===-2 && edge) scene[dest] = outline;
      }
    }
  }
  const renderer = {
    width,height,tier,
    begin({x=0,y=0,background=0}={}) {
      if (!finite(x) || !finite(y)) throw RangeError('Invalid camera position');
      scene.fill(ink(background));
      lights?.fill(0);
      dx = cameraX = x;
      dy = cameraY = y;
      return renderer;
    },
    layer(horizontal=1,vertical=horizontal) {
      if (!finite(horizontal) || !finite(vertical)) throw RangeError('Invalid parallax');
      dx = cameraX*horizontal;
      dy = cameraY*vertical;
      return renderer;
    },
    rect(x,y,w,h,color) {
      x = project(x,dx); y = project(y,dy);
      if (!integer(w,0,Number.MAX_SAFE_INTEGER) || !integer(h,0,Number.MAX_SAFE_INTEGER))
        throw RangeError('Invalid rectangle size');
      ink(color);
      const left = Math.max(0,x), right = Math.min(width,x+w), bottom = Math.min(height,y+h);
      if (left<right) for (let j=Math.max(0,y);j<bottom;j++)
        scene.fill(color,j*width+left,j*width+right);
      return renderer;
    },
    sprite(sprite,x,y,{outline,flipX=false,flipY=false}={}) {
      if (outline!==undefined) ink(outline);
      blit(asset(sprites,sprite),project(x,dx),project(y,dy),outline,flipX,flipY);
      return renderer;
    },
    tiles(map,x=0,y=0) {
      const {art,grid} = asset(maps,map), {cols,rows,tileWidth:w,tileHeight:h} = map;
      x = project(x,dx); y = project(y,dy);
      const left = Math.max(0,Math.floor(-x/w)), right = Math.min(cols,Math.ceil((width-x)/w));
      const top = Math.max(0,Math.floor(-y/h)), bottom = Math.min(rows,Math.ceil((height-y)/h));
      for (let j=top;j<bottom;j++) for (let i=left;i<right;i++) {
        const id = grid[j*cols+i];
        if (id>=0) blit(art[id],x+i*w,y+j*h);
      }
      return renderer;
    },
    light(x,y,radius,intensity=1) {
      x = project(x,dx); y = project(y,dy);
      if (!finite(radius) || radius<1 || !finite(intensity) || intensity<0)
        throw RangeError('Invalid point light');
      if (!intensity) return renderer;
      lights ??= new Float32Array(scene.length);
      const r = Math.ceil(radius), left = Math.max(0,x-r), right = Math.min(width,x+r+1);
      const bottom = Math.min(height,y+r+1), rr = radius*radius;
      for (let j=Math.max(0,y-r);j<bottom;j++) {
        const v = (j-y)**2;
        for (let i=left;i<right;i++) {
          const f = 1-((i-x)**2+v)/rr;
          if (f>0) lights[j*width+i] += intensity*f*f;
        }
      }
      return renderer;
    },
    finish({ambient=1}={}) {
      if (!finite(ambient) || ambient<0) throw RangeError('Invalid ambient light');
      for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i++) {
        const c = scene[i], k = ambient+(lights ? lights[i] : 0);
        const threshold = dither ? bayer[(y&3)*4+(x&3)] : 0;
        const bias = threshold*(classic?85:limited?40:8);
        const r = channel((c>>16)*k,bias), g = channel((c>>8&255)*k,limited?bias:bias/2);
        const b = channel((c&255)*k,bias);
        pixels[i] = limited ? swatches[classic ? nearest16(r<<16|g<<8|b) : indexed(r,g,b)]
          : (r>>3)<<11 | (g>>2)<<5 | b>>3;
      }
      return frame;
    },
  };
  return Object.freeze(renderer);
}

// Emissions are explicit simulation inputs, independent of display rate.
// Recycle expired slots without creating an object for every spark.
export function createParticles({capacity=128,gravity=0}={}) {
  if (!integer(capacity,1,4096) || !finite(gravity)) throw RangeError('Invalid particle settings');
  const slots = Array.from({length:capacity},()=>({}));
  let count = 0;
  return Object.freeze({
    get count() { return count; },
    emit({x,y,vx=0,vy=0,life,color}) {
      if (![x,y,vx,vy,life].every(finite) || life<=0) throw RangeError('Invalid particle');
      ink(color);
      if (count===capacity) return false;
      const p = slots[count++];
      p.x=x; p.y=y; p.vx=vx; p.vy=vy; p.life=life; p.color=color;
      return true;
    },
    step(dt=1) {
      if (!finite(dt) || dt<0) throw RangeError('Invalid particle step');
      for (let i=count-1;i>=0;i--) {
        const p = slots[i];
        p.life -= dt;
        p.x += p.vx*dt;
        p.y += (p.vy+.5*gravity*dt)*dt;
        p.vy += gravity*dt;
        if (p.life<=0 || !finite(p.x) || !finite(p.y)) {
          slots[i] = slots[--count];
          slots[count] = p;
        }
      }
    },
    draw(renderer) {
      for (let i=0;i<count;i++) {
        const p = slots[i];
        renderer.rect(p.x,p.y,1,1,p.color);
      }
    },
  });
}
