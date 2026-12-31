import assert from 'node:assert/strict';
import test from 'node:test';
import {inflateSync} from 'node:zlib';
import {setImmediate as turn} from 'node:timers/promises';
import {adaptiveDisplay,bitmapSurface} from '@lowtolerance/taf/term/bitmap';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {detectClient,openRemoteSession} from '@lowtolerance/taf/term/client';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const grants = {kittyGraphics:true,kittyFrames:true,cellWidth:8,cellHeight:16};

// An independent model of the commands TAF sends. Pixels are packed RGB.
function terminal() {
  let frames, w, h, shown = 1, body = [], open;
  function png(b) {
    let at = 8, table, clear, idat = [], width, height;
    while (at<b.length) {
      const n = b.readUInt32BE(at), name = b.toString('latin1',at+4,at+8), data = b.subarray(at+8,at+8+n);
      if (name==='IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); assert.deepEqual([...data.subarray(8)],[8,3,0,0,0]); }
      if (name==='PLTE') table = data;
      if (name==='tRNS') { assert.deepEqual([...data],[0]); clear = true; }
      if (name==='IDAT') idat.push(data);
      at += n+12;
    }
    const raw = inflateSync(Buffer.concat(idat)), out = [];
    assert.equal(raw.length,(width+1)*height);
    for (let y=0,i=0;y<height;y++) {
      assert.equal(raw[i++],0);
      for (let x=0;x<width;x++) { const v = raw[i++]; assert.ok(v*3<table.length); out.push(clear && !v ? undefined : table.readUIntBE(v*3,3)); }
    }
    return {width,height,out};
  }
  function run(k,data) {
    const n = (key,other)=>k[key]===undefined ? other : Number(k[key]);
    if (k.a==='d') { frames = undefined; return; }
    if (k.a==='a') { shown = n('c'); assert.ok(frames[shown]); return; }
    if (k.a==='c') {
      const from = frames[n('r')], to = frames[n('c')], cw = n('w',w), ch = n('h',h), X = n('X',0), Y = n('Y',0), x = n('x',0), y = n('y',0);
      assert.ok(from && to && k.C==='1' && X>=0 && Y>=0 && X+cw<=w && Y+ch<=h && x+cw<=w && y+ch<=h);
      for (let j=0;j<ch;j++) for (let i=0;i<cw;i++) to[(y+j)*w+x+i] = from[(Y+j)*w+X+i];
      return;
    }
    let image;
    if (k.f==='100') image = png(data);
    else {
      const raw = k.o==='z' ? inflateSync(data) : data, bytes = k.f==='32' ? 4 : 3, out = [];
      image = {width:n('s'),height:n('v'),out};
      assert.equal(raw.length,image.width*image.height*bytes);
      for (let i=0;i<raw.length;i+=bytes) out.push(bytes===4 && !raw[i+3] ? undefined : raw.readUIntBE(i,3));
    }
    if (k.a==='T') { frames = [undefined,image.out]; ({width:w,height:h} = image); shown = 1; return; }
    assert.equal(k.a,'f');
    if (!k.r) { frames.push(frames[n('c')].slice()); assert.equal(frames.length,3); }
    const target = frames[n('r',frames.length-1)], x = n('x',0), y = n('y',0);
    assert.ok(x+image.width<=w && y+image.height<=h);
    image.out.forEach((v,i)=>{ if (v!==undefined) target[(y+Math.floor(i/image.width))*w+x+i%image.width] = v; });
  }
  return {
    write(text) {
      for (const [,control,data='',] of text.matchAll(/\x1b_G([^;\x1b]*)(?:;([^\x1b]*))?\x1b\\/g)) {
        const k = Object.fromEntries(control.split(',').map(s=>s.split('=')));
        if (!open) open = k;
        else if (open.a==='f') assert.equal(k.a,'f');
        assert.ok(data.length<=4096);
        body.push(data);
        if (k.m!=='1') { const first = open; open = undefined; run(first,Buffer.from(body.join(''),'base64')); body = []; }
      }
    },
    get pixels() { return frames?.[shown]; },
  };
}
const rgb = v=>Math.floor((v>>11)*255/31)<<16 | Math.floor(((v>>5)&63)*255/63)<<8 | Math.floor((v&31)*255/31);

function open(t,caps=grants) {
  const wire = new MemoryTransport({caps:makeCaps('modern',caps)}), session = new TerminalSession(wire), screen = terminal();
  t.after(()=>session.close());
  const display = adaptiveDisplay(session,{request:'auto'});
  return {wire,session,screen,display,show(frame) {
    const mode = display.present(frame), sent = Buffer.concat(wire.take()).toString('latin1');
    screen.write(sent);
    if (mode==='kitty') assert.deepEqual(screen.pixels,Array.from(frame.pixels,rgb));
    return {mode,sent};
  }};
}
let seed = 7;
const random = ()=>(seed = (Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
const world = Uint16Array.from({length:256*256},()=>Math.floor(random()*60)*997&65535);
const view = (dx,dy,w=160,h=96)=>({width:w,height:h,pixels:Uint16Array.from({length:w*h},(_,i)=>world[(Math.floor(i/w)+dy)*256+i%w+dx])});

test('updates patch the shown image, unchanged frames send nothing and pans move pixels',t=>{
  const c = open(t), frame = view(0,0), full = c.show(frame);
  assert.match(full.sent,/a=T,i=731,p=1,C=1,f=100/);
  assert.deepEqual(c.show(frame),{mode:'kitty',sent:''});
  frame.pixels[70*160+90] ^= 31;
  const dot = c.show(frame);
  assert.match(dot.sent,/^\x1b_Ga=f,i=731,r=1,x=90,y=70,f=100/);
  assert.ok(dot.sent.length<200);
  const pan = c.show(view(3,2));
  assert.match(pan.sent,/a=f,i=731,c=1,.*a=c,.*a=a,i=731,c=2/s);
  assert.ok(pan.sent.length<full.sent.length/3,pan.sent.length+' '+full.sent.length);
  for (let i=2;i<12;i++) assert.ok(!c.show(view(3*i,2*i)).sent.includes('a=T'));
  // A dense scene cut is an ordinary replacement, still exact.
  c.show(view(90,150));
});

test('many colors, sparse photo edits and random changes stay exact',t=>{
  const c = open(t), w = 120, h = 80;
  const frame = {width:w,height:h,pixels:Uint16Array.from({length:w*h},()=>random()*65536)};
  assert.match(c.show(frame).sent,/a=T,.*f=24,o=z/);
  for (let i=0;i<9600;i+=11) frame.pixels[i] ^= 1+Math.floor(random()*9000);
  assert.match(c.show(frame).sent,/a=f,i=731,r=1,.*f=32,o=z/);
  for (let n=0;n<20;n++) {
    for (let i=0;i<n*n*20;i++) frame.pixels[Math.floor(random()*w*h)] = random()*65536;
    c.show(frame);
  }
  for (const [a,b] of [[1,1],[15,17],[33,1],[2,40]]) { c.show(view(0,0,a,b)); c.show(view(1,1,a,b)); }
});

test('lost ownership, resize, revocation and rejected output restart from a complete image',t=>{
  const c = open(t), a = view(0,0), b = view(3,0);
  c.show(a); c.show(b);
  c.session.flush();
  c.screen.write(Buffer.concat(c.wire.take()).toString('latin1'));
  assert.equal(c.screen.pixels,undefined);
  assert.match(c.show(a).sent,/a=T/);
  c.wire.resize(50,18);
  c.wire.take();
  assert.match(c.show(b).sent,/a=T/);
  c.wire.caps = {...c.wire.caps,kittyFrames:false};
  assert.match(c.show(a).sent,/a=T,.*f=24/);
  assert.match(c.show(b).sent,/a=T,.*f=24/);
  const small = adaptiveDisplay(c.session,{request:'auto',maxBitmapBytes:3000,id:9}), flat = {width:160,height:96,pixels:new Uint16Array(160*96)};
  c.wire.caps = {...c.wire.caps,kittyFrames:true};
  assert.equal(small.present(flat),'kitty');
  assert.equal(small.present(a),'blocks');
  c.wire.take();
  assert.equal(small.present(flat),'kitty');
  assert.match(Buffer.concat(c.wire.take()).toString('latin1'),/a=T,i=9/);
});

test('one surface keeps a separate reference for each session',t=>{
  const surface = bitmapSurface({...makeCaps('modern'),...grants},'auto');
  const pair = [0,1].map(()=>{
    const wire = new MemoryTransport({caps:makeCaps('modern',grants)}), session = new TerminalSession(wire);
    t.after(()=>session.close());
    return {session,read:()=>Buffer.concat(wire.take()).toString('latin1')};
  });
  surface.present(pair[0].session,view(0,0));
  surface.present(pair[1].session,view(0,0));
  for (const p of pair) assert.match(p.read(),/a=T/);
  surface.present(pair[1].session,view(3,0));
  assert.equal(pair[0].read(),'');
  assert.doesNotMatch(pair[1].read(),/a=T/);
  assert.doesNotMatch(surface.draw(view(0,0),80,25),/f=100/);
});

const da = '\x1b[?62;4c';
async function negotiate(answer,allow={kittyGraphics:true,kittyFrames:true}) {
  const wire = new MemoryTransport({caps:makeCaps('modern',{term:'xterm-256color'})});
  const done = detectClient(wire,{allow});
  await turn();
  wire.take();
  wire.send(Buffer.from(da));
  await turn();
  const request = Buffer.concat(wire.take()).toString('latin1');
  const queries = [...request.matchAll(/\x1b_G([^;\x1b]*)(?:;[^\x1b]*)?\x1b\\/g)].map(m=>m[1]);
  for (const ch of queries.map(answer).join('')+da) wire.send(Buffer.from(ch));
  const caps = await done;
  wire.close();
  return {caps,queries};
}
const plain = q=>'\x1b_Gi='+/i=(\d+)/.exec(q)[1]+';OK\x1b\\';
const real = q=>q.includes('e=') ? '\x1b_G'+q.replace('a=q,','').split(',').sort((a,b)=>a[0]==='i'?-1:b[0]==='i'?1:a<b?1:-1).join(',')+';OK\x1b\\' : plain(q);

test('only complete feature replies grant frames, and only when the host allows them',async()=>{
  const yes = await negotiate(real);
  assert.equal(yes.queries.length,5);
  assert.equal(yes.caps.kittyGraphics,true);
  assert.equal(yes.caps.kittyFrames,true);
  for (const answer of [plain, q=>q.includes('e=c') ? '' : real(q), q=>real(q).replace(',C=1',''),
    q=>q.includes('e=a') ? real(q).replace('OK','EINVAL:no') : real(q), q=>q.includes('e=') ? '' : plain(q)]) {
    const {caps} = await negotiate(answer);
    assert.equal(caps.kittyGraphics,true);
    assert.ok(!caps.kittyFrames);
  }
  const off = await negotiate(real,{kittyGraphics:true});
  assert.equal(off.queries.length,1);
  assert.ok(!off.caps.kittyFrames);
  await assert.rejects(openRemoteSession(new MemoryTransport({kind:'ssh'}),{kittyFrames:1}),TypeError);
});
