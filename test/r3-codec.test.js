import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {advertised, Encoder, probe, wrap} from '../packages/taf-indexed/index.mjs';
import {decodeIndexed} from './fixtures/r3-idx1.js';

function texture(seed=1) {
  const pixels = Buffer.alloc(64000);
  for (let i=0; i<pixels.length; i++) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  return pixels;
}

function shift(base,x,y) {
  const pixels = Buffer.alloc(64000);
  for (let i=0; i<pixels.length; i++) {
    pixels[i] = base[(Math.floor(i/320)+y+200)%200*320+(i%320+x+320)%320];
  }
  return pixels;
}

function accept(candidate,previous,palette,indices,flags) {
  const decoded = decodeIndexed(candidate.wire,previous);
  assert.equal(decoded.seq,candidate.seq);
  assert.equal(decoded.flags,flags);
  assert.deepEqual(decoded.palette,palette);
  assert.deepEqual(decoded.indices,indices);
  candidate.commit();
  return decoded;
}

test('IDX1 requires a standalone token in one bounded, printable version reply',()=>{
  assert.equal(probe,'\x1b[>q');
  const reply = body => '\x1bP>|'+body+'\x1b\\';
  const relay = reply('TAF Relay Native IDX1');
  assert.equal(advertised(relay),true);
  assert.equal(advertised(reply('Relay IDX1 other')),true);
  assert.equal(advertised(reply('x'.repeat(91)+' IDX1')),true);
  for (const bad of ['TAF Relay Native IDX1','\x1b_Gi=1;OK\x1b\\',reply('Relay'),reply('Relay NOIDX1'),reply(' IDX1'),
    reply('Relay IDX10'),reply('Relay IDX1!'),reply('Relay\tIDX1'),reply('Relay\n IDX1'),
    reply('x'.repeat(92)+' IDX1'),relay.slice(0,-1),relay+relay,' '+relay,relay+'\n',null]) {
    assert.equal(advertised(bad),false);
  }
});

test('IDX1 wire represents static, palette-only, combined and periodic key frames',()=>{
  const encoder = new Encoder({id:65535,cols:100,rows:37,motion:true});
  let palette = Buffer.alloc(768,42), indices = texture();
  const key = encoder.prepare(palette,indices);
  assert.ok(key.wire.startsWith('\x1b_Ga=T,i=65535,C=1,f=1001,o=z,s=320,v=200,c=100,r=37,q=2,m=1;'));
  assert.ok(!/[\r\n\xff]/.test(key.wire));
  let frame = accept(key,undefined,palette,indices,0);
  assert.deepEqual([frame.id,frame.cols,frame.rows,frame.seq],[65535,100,37,0]);
  const next = encoder.prepare(palette,indices);
  const single = bytes => '\x1b_Ga=T,i=65535,C=1,f=1001,o=z,s=320,v=200,c=100,r=37,q=2,m=0;'+
    deflateSync(bytes,{level:1}).toString('base64')+'\x1b\\';
  assert.equal(next.wire,single(Buffer.of(1,0)));
  frame = accept(next,frame,palette,indices,0);
  palette = Buffer.alloc(768,255);
  const cycle = encoder.prepare(palette,indices);
  assert.equal(cycle.wire,single(Buffer.concat([Buffer.of(2,1),palette])));
  frame = accept(cycle,frame,palette,indices,1);
  palette = Buffer.alloc(768);
  indices = shift(indices,2,-1);
  frame = accept(encoder.prepare(palette,indices),frame,palette,indices,3);
  for (let n=4; n<=30; n++) {
    frame = accept(encoder.prepare(palette,indices),frame,palette,indices,0);
    assert.equal(frame.seq,n%30);
  }
});

test('IDX1 commits are isolated per encoder, take immutable snapshots and reject stale proposals',()=>{
  const a = new Encoder(), b = new Encoder();
  const palette = new Uint8Array(768), indices = new Uint8Array(64000);
  const black = Buffer.alloc(768), blank = Buffer.alloc(64000);
  const dropped = a.prepare(black,texture());
  const first = a.prepare(palette.buffer,indices.buffer);
  const other = b.prepare(palette,indices);
  palette.fill(17);
  indices.fill(42);
  const start = accept(first,undefined,black,blank,0);
  assert.throws(first.commit,/stale/);
  assert.throws(dropped.commit,/stale/);
  const second = a.prepare(palette,indices);
  const sibling = a.prepare(black,blank,{key:true});
  accept(second,start,Buffer.from(palette),Buffer.from(indices),3);
  assert.throws(sibling.commit,/stale/);
  const retired = a.prepare(black,blank);
  a.reset();
  assert.throws(retired.commit,/stale/);
  assert.equal(a.prepare(black,blank).seq,0);
  const independent = accept(other,undefined,black,blank,0);
  accept(b.prepare(black,blank),independent,black,blank,0);
});

test('IDX1 rejects missing dependencies, replay and cross-ID deltas, then recovers with a key',()=>{
  const encoder = new Encoder({motion:true}), palette = Buffer.alloc(768);
  const pixels = texture(), shifted = shift(pixels,5,1);
  const first = accept(encoder.prepare(palette,pixels),undefined,palette,pixels,0);
  const lost = encoder.prepare(palette,shifted);
  lost.commit();
  const later = encoder.prepare(palette,pixels);
  later.commit();
  assert.throws(()=>decodeIndexed(later.wire,first),/sequence/);
  assert.throws(()=>decodeIndexed(lost.wire),/reference/);
  assert.throws(()=>decodeIndexed(lost.wire.replace('i=1,','i=2,'),first),/reference/);
  const recovered = accept(encoder.prepare(palette,shifted,{key:true}),first,palette,shifted,0);
  assert.equal(recovered.seq,0);
  const next = encoder.prepare(palette,pixels);
  const current = accept(next,recovered,palette,pixels,2);
  assert.throws(()=>decodeIndexed(next.wire,current),/sequence/);
});

test('IDX1 raw tiles and explicit signed offsets override motion, including the last partial band',()=>{
  const palette = Buffer.alloc(768), before = texture(), after = texture(2);
  const encoder = new Encoder({motion:true});
  const frame = accept(encoder.prepare(palette,before),undefined,palette,before,0);
  const raw = encoder.prepare(palette,after,{offsets:[]});
  const vectors = Buffer.alloc(520,Buffer.of(0,128));
  assert.equal(raw.wire,wrap(Buffer.concat([Buffer.of(1,2),vectors,after])));
  for (const d of [-32767,-1,0,1,32767]) {
    const next = Buffer.from(after);
    for (let i=0; i<64000; i+=2) if (i+d>=0 && i+d<64000) next[i] = before[i+d];
    const proposal = encoder.prepare(palette,next,{offsets:new Int16Array([d])});
    assert.deepEqual(decodeIndexed(proposal.wire,frame).indices,next);
  }
  accept(raw,frame,palette,after,2);
});

test('IDX1 residual mapping round-trips every predictor and current index pair',()=>{
  const palette = Buffer.alloc(768);
  // Anchor every tile with an unchanged pixel so the sender selects offset zero.
  for (let pass=0; pass<2; pass++) {
    const prior = Buffer.alloc(64000), pixels = Buffer.alloc(64000);
    let pair = pass*32768;
    for (let i=0; i<pixels.length && pair<(pass+1)*32768; i++) {
      if (i%16 === 0) continue;
      prior[i] = pair >> 8;
      pixels[i] = pair++ & 255;
    }
    const encoder = new Encoder();
    const first = accept(encoder.prepare(palette,prior),undefined,palette,prior,0);
    accept(encoder.prepare(palette,pixels,{offsets:[0]}),first,palette,pixels,2);
  }
});

test('IDX1 bounded motion search preserves wraparound shifts, diagonal pans and scene cuts',()=>{
  const palette = Buffer.alloc(768), pixels = texture();
  const encoder = new Encoder({motion:true});
  const first = accept(encoder.prepare(palette,pixels),undefined,palette,pixels,0);
  for (const [x,y] of [[1,0],[2,0],[3,0],[16,0],[0,1],[0,2],[1,1],[-1,-1],[3,3],[null,null]]) {
    const next = x===null ? texture(2) : shift(pixels,x,y);
    const ordinary = encoder.prepare(palette,next,{motion:false});
    const motion = encoder.prepare(palette,next);
    for (const candidate of [ordinary,motion]) {
      const decoded = decodeIndexed(candidate.wire,first);
      assert.deepEqual(decoded.palette,palette);
      assert.deepEqual(decoded.indices,next);
      assert.equal(decoded.flags,2);
    }
    if (x===2 || x===3 || y===2 || (x && y)) assert.ok(motion.wire.length < ordinary.wire.length / 4);
  }
});

test('IDX1 rejects malformed inputs before altering a reference or searching offsets',()=>{
  const encoder = new Encoder(), palette = Buffer.alloc(768), pixels = texture();
  const first = encoder.prepare(palette,pixels);
  for (const options of [{id:0},{rows:65536},{cols:1.2},{motion:'yes'}]) {
    assert.throws(()=>new Encoder(options));
  }
  for (const offsets of [Array(65).fill(1),[32768],[-32768],[0.2],[NaN],Array(1),null]) {
    assert.throws(()=>encoder.prepare(palette,pixels,{offsets}),RangeError);
  }
  assert.throws(()=>encoder.prepare(palette,pixels,{key:'yes'}),TypeError);
  assert.throws(()=>encoder.prepare(palette,Buffer.alloc(64001)),RangeError);
  assert.throws(()=>encoder.prepare(palette.subarray(1),pixels),RangeError);
  assert.throws(()=>encoder.prepare(Array(768).fill(256),pixels),RangeError);
  assert.throws(()=>wrap(Buffer.alloc(65291)),RangeError);
  assert.throws(()=>wrap(Buffer.of(1,0),{id:0}),RangeError);
  accept(first,undefined,palette,pixels,0);
});

test('IDX1 reference receiver rejects incomplete frames, bad flags, tails and invalid vector bounds',()=>{
  const encoder = new Encoder(), palette = Buffer.alloc(768), indices = texture();
  const key = encoder.prepare(palette,indices);
  const frame = accept(key,undefined,palette,indices,0);
  const delta = Buffer.alloc(64522);
  delta.set([1,2]);
  delta.writeInt16LE(-1,2);
  assert.throws(()=>decodeIndexed(wrap(delta),frame),/vector/);
  delta.writeInt16LE(0,2);
  delta.writeInt16LE(1,520);
  assert.throws(()=>decodeIndexed(wrap(delta),frame),/vector/);
  const stream = bytes => wrap(Buffer.of(1,0)).replace(/;[^;]*\x1b\\$/,';'+bytes.toString('base64')+'\x1b\\');
  const valid = deflateSync(Buffer.of(1,0));
  for (const bad of [key.wire.slice(0,-1),key.wire.replace('m=1','m=0'),key.wire+'x',
    wrap(Buffer.of(0)),wrap(Buffer.of(1,4)),wrap(Buffer.of(1,1)),wrap(Buffer.of(1,0,0)),
    stream(Buffer.concat([valid,valid])),stream(deflateSync(Buffer.alloc(65291)))]) {
    assert.throws(()=>decodeIndexed(bad,frame));
  }
  accept(encoder.prepare(palette,indices),frame,palette,indices,0);
});
