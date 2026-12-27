// Use the pinned public adapters with a moving calibration pattern. No game
// data or running BBS is needed. Measure complete presentations after warmup.
import assert from 'node:assert/strict';
import {copyFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';

const [, , retro, doom] = process.argv;
if (!retro || !doom) throw Error('Supply the pinned TAF-Retro and TAF-DOOM directories');
const width=160, height=96, cols=80, rows=25, count=48;
const raw=new Uint8Array(1024);
const colors=Uint16Array.of(0,0xf800,0x07e0,0x001f,0xffff,0x07ff,0xf81f,0xffe0);
colors.forEach((c,i)=>raw.set([(c&31)*255/31,((c>>5)&63)*255/63,(c>>11)*255/31],i*4));
const frames=Array.from({length:count},(_,t)=>{
  const pixels=Uint8Array.from({length:width*height},(_,i)=>{
    const x=i%width,y=Math.floor(i/width);
    return x>=3*t && x<3*t+12 && y>=32 && y<64 ? 4 : ((x>>4)+(y>>4))&3;
  });
  return {
    indexed:{width,height,pixels,palette:{raw}},
    rgb:{width,height,pitch:width,pixels:Uint16Array.from(pixels,i=>colors[i])},
  };
});
function measure(name,draw) {
  for (const frame of frames.slice(-4)) draw(frame);
  const start=process.cpuUsage(), bytes=[];
  for (const frame of frames) bytes.push(draw(frame));
  const {user,system}=process.cpuUsage(start);
  assert.ok(bytes.every(n=>n>0 && n<=1024*1024),name);
  console.log(JSON.stringify({name,frames:count,cpuMs:(user+system)/1000,
    wireBytes:bytes.reduce((a,b)=>a+b),maxFrame:Math.max(...bytes)}));
}

// The external adapters import TAF by name. Resolve it against this checkout
// without installing dependencies or editing the reference applications.
const tmp=mkdtempSync(fileURLToPath(new URL('../.m2-media-',import.meta.url)));
async function adapter(root,file,name) {
  const path=join(tmp,name+'.mjs');
  copyFileSync(join(root,'src',file+'.js'),path);
  return import(pathToFileURL(path));
}
try {
  for (const [name,root,format] of [['Retro',retro,'rgb'],['DOOM',doom,'indexed']]) {
    const {PixelSurface}=await adapter(root,'pixels',name);
    for (const profile of ['ansi','modern']) {
      const caps=makeCaps(profile),screen=new Screen(cols,rows),surface=new PixelSurface();
      const classic=profile==='ansi';
      measure(name+' '+profile,frame=>{
        surface.draw(screen,frame[format],{x:0,y:0,w:cols,h:rows},{classic,blocks:'sextant'});
        const out=screen.render(caps);
        assert.doesNotMatch(out,/\x1b(?:P|_G)/);
        if (classic) assert.doesNotMatch(out,/(?:38|48);[25];/);
        return caps.encode(out).length;
      });
      assert.equal(screen.render(caps),'');
    }
  }
  const {gameDisplay}=await adapter(retro,'bitmap','display');
  const features={sixel:true,kittyGraphics:true,cellWidth:8,cellHeight:16};
  for (const caps of [makeCaps('modern'),{...features,plain:true},{...makeCaps('ansi'),...features}])
    assert.equal(gameDisplay(caps,'auto',assert.fail),undefined);
  for (const mode of ['sixel','kitty']) {
    let bytes=0,cleanup=0,blocked=false;
    const display=gameDisplay({...makeCaps('modern'),...features},mode,(data,control)=>{
      if (control) { cleanup++; return; }
      assert.ok(data.slice(0,32).includes(mode==='kitty'?'\x1b_G':'\x1bP'));
      bytes+=Buffer.byteLength(data);
      return !blocked;
    });
    measure('Retro '+mode,({rgb})=>{
      bytes=0;
      assert.equal(display.show(rgb,cols,rows),true);
      return bytes;
    });
    assert.equal(cleanup,0);
    blocked=true;
    assert.equal(display.show(frames[0].rgb,cols,rows),false);
    display.clear();
    assert.equal(cleanup,1);
    blocked=false;
    assert.equal(display.show(frames[0].rgb,cols,rows),true);
    display.clear();
    assert.equal(cleanup,2);
  }
} finally { rmSync(tmp,{recursive:true,force:true}); }
