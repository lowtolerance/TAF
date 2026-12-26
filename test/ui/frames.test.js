import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPackageStore } from '@lowtolerance/taf/packages';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { decodeFrames, frameTrack, validateSequence } from '@lowtolerance/taf/ui/frames';
import { createTimeline } from '@lowtolerance/taf/ui/timeline';
import { createElement as h } from '@lowtolerance/taf/ui/node';
import { createView } from '@lowtolerance/taf/ui/view';
import { archive, entry } from '../../scripts/fixtures/tar.mjs';

const sheet = {
  version:1, kind:'sprite', cols:3, rows:2,
  frames:[
    {data:' ╥ \n═╩═',durationMs:90,fg:11,bg:4},
    {data:' ╫\r\n~╨~',durationMs:15,fg:7},
    {data:' ║',durationMs:50},
  ],
};
const ansi = data => ({...sheet,kind:'ansi',frames:[{data,durationMs:100}]});

test('sprite sheets decode once into detached cells and honor uneven holds and offsets',()=>{
  const seq = decodeFrames(sheet);
  for (const source of [JSON.stringify(sheet), Buffer.from(JSON.stringify(sheet))])
    assert.deepEqual(decodeFrames(source),seq);
  assert.deepEqual(seq.durationsMs,[90,15,50]);
  assert.equal(seq.durationMs,155);
  assert.equal(seq.frames[1].ch.join(''),' ╫ ~╨~');
  assert.equal(seq.frames[2].ch.join(''),' ║    ');
  assert.deepEqual([...seq.frames[0].fg],[11,11,11,11,11,11]);
  assert.deepEqual([...seq.frames[0].bg],[4,4,4,4,4,4]);
  const track = frameTrack('flag',seq,{atMs:5});
  const player = createTimeline({id:'intro',tracks:[track]},{now:()=>0});
  assert.equal(player.durationMs,160);
  for (const [ms,index] of [[0,0],[5,0],[94.9,0],[95,1],[109.9,1],[110,2],[160,2]])
    assert.deepEqual(player.sample(ms),[{target:'flag',property:'frame',value:index}]);
  assert.equal(player.status,'finished');
  const loop = createTimeline({id:'loop',tracks:[frameTrack('flag',seq)],loop:true},{now:()=>0});
  loop.seek(15500+140);
  assert.equal(loop.sample()[0].value,2);
  loop.seek(155);
  assert.equal(loop.sample()[0].value,0);
  loop.cancel();
});

test('timed ANSI is cell data with independent styles, wide pairs and grapheme-safe clips',()=>{
  const source = ansi('\x1b[31;104;1m界\x1b[22;39;49mA\n\x1b[95;42me\u0301\x1b[mB');
  source.frames.push({data:'[{}',durationMs:50});
  const {frames:[first,second]} = decodeFrames(JSON.stringify(source));
  assert.deepEqual(first.ch,['界','','A','e\u0301','B',' ']);
  assert.deepEqual([...first.at],[BOLD,BOLD,0,0,0,0]);
  assert.deepEqual([...first.fg],[1,1,-1,13,-1,-1]);
  assert.deepEqual([...first.bg],[12,12,-1,2,-1,-1]);
  assert.equal(second.fg[0],-1);
  const view = createView(), screen = new Screen(5,2);
  view.draw(screen,h('surface',{frame:first,x:-1}));
  assert.equal(screen.get(0,0).ch,' ');
  assert.equal(screen.get(1,0).ch,'A');
  screen.clear();
  view.draw(screen,h('surface',{frame:first}));
  const caps = makeCaps('ansi');
  const encoded = caps.decode(caps.encode(screen.render(caps)));
  assert.match(encoded,/é/);
  assert.doesNotMatch(encoded,/\x1b\[31;104;1m|38;2;|48;2;/);
  assert.ok(!screen.ch.some(ch=>ch.includes('\x1b')));
  view.dispose();
});

test('unsupported terminal commands, control glyphs and split clusters never reach a surface',()=>{
  for (const data of ['\x1b[2J','\x1bD','\x1b[1;1H','\x1b[?25h','\x1b]52;x\x07','\x1b[31',
    '\x1b[5m','\x1b[38;5;1m','\x1b[0;0;0;0;0;0;0;0;0m','\x1b[m'.repeat(41),
    '\x9b','\t','\r','\x7f','\x07','\x00','\ud800','\u2028','\u202e','\u200F',
    'a\x1b[0m\u0301','a'+'\u0301'.repeat(32),'abcd','ab界','a\nb\nc']) {
    assert.throws(()=>decodeFrames(ansi(data)),error=>!/[\x00-\x1f\x7f-\x9f]/.test(error.message));
  }
  const sgr = '\x1b[31mA';
  assert.throws(()=>decodeFrames({...ansi(sgr),kind:'sprite'}),/control/);
  const malformed = '{"secret\\u001b[31m":';
  assert.throws(()=>decodeFrames(malformed),error=>!error.message.includes('secret'));
});

test('frame documents accept only finite, acyclic data with no hooks or hidden fields',()=>{
  let ran = false;
  const callback = ()=>{ ran = true; };
  const cyclic = {...sheet};
  cyclic.frames = [cyclic];
  const getter = Object.defineProperty({...sheet.frames[0]},'data',{get:callback});
  const accessor = Object.defineProperty([],0,{get:callback});
  for (const source of [null,[],cyclic,Uint8Array.of(0xff),'[[[[0]]]]',
    JSON.stringify(sheet).replace('"version"', '"vers\\u0069on":1,"version"'),
    {...sheet, version:2}, {...sheet,kind:'gif'}, {...sheet,source:'file'},
    {...sheet,frames:accessor}, {...sheet,frames:[getter]}, {...sheet,toJSON:callback},
    {...sheet,frames:[{data:callback,durationMs:1}]}, {...sheet,frames:new Array(1)},
    {...sheet,frames:[{...sheet.frames[0],fg:16}]}, {...sheet,frames:[{...sheet.frames[0],bg:-2}]},
    {...sheet,kind:'ansi'}, {...sheet,frames:[{...sheet.frames[0],durationMs:0.1}]}])
    assert.throws(()=>decodeFrames(source));
  assert.equal(ran,false);
});

test('input, cell, time and track budgets apply before any timeline registration',()=>{
  const max = 1024*1024;
  for (const source of [new Uint8Array(max+1),' '.repeat(max+1),ansi('█'.repeat(max/3+1)),
    {...sheet,frames:[]}, {...sheet,frames:Array(128).fill(sheet.frames[0])},
    {...sheet,cols:1025}, {...sheet,rows:513}, {...sheet,rows:512,cols:512},
    {...sheet,rows:NaN}, {...sheet,cols:0}, {...sheet,rows:-1}])
    assert.throws(()=>decodeFrames(source),RangeError);
  for (const ms of [0,-1,0.5,NaN,Infinity,600000])
    assert.throws(()=>validateSequence(1,1,[1,ms]),RangeError);
  assert.equal(validateSequence(1024,256,[600000]),600000);
  const seq = decodeFrames(JSON.stringify({...sheet,frames:Array(127).fill(sheet.frames[0])}));
  const track = frameTrack('ship',seq);
  assert.equal(track.keyframes.length,128);
  assert.doesNotThrow(()=>createTimeline({id:'max',tracks:[track]}));
  assert.throws(()=>frameTrack('',seq));
  assert.throws(()=>frameTrack('ship',seq,{atMs:0x7fffffff}));
  assert.throws(()=>frameTrack('ship',{...seq,durationMs:0}));
  assert.throws(()=>frameTrack('ship',{...seq,frames:[]}));
});

test('active W8 package bytes are pinned, a bad replacement leaves the scene intact and rollback restores it',t=>{
  const dir = mkdtempSync(join(tmpdir(),'taf-frames-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const store = createPackageStore(join(dir,'store'),{target:'1.4.0'});
  const id = 'test.flags', name = 'art/flag.json';
  function install(version,asset) {
    const manifest = {schema:1,id,label:'Flags',entry:'flags',taf:'^1.4.0',version};
    const bytes = archive(entry('app/taf.json',JSON.stringify(manifest)),entry('app/'+name,JSON.stringify(asset)));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const file = join(dir,version+'.tgz');
    writeFileSync(file,bytes);
    store.install(file,{sha256});
    return sha256;
  }
  const load = sha => decodeFrames(store.readFile(id,sha,name));
  const first = install('1.0.0',sheet);
  const view = createView({now:()=>0}), screen = new Screen(3,2);
  const scene = load(first);
  const player = view.motion.play({id:'scene',tracks:[frameTrack('flag',scene)]});
  view.draw(screen,h('surface',{id:'flag',frame:scene.frames[0],frames:scene.frames}));
  const replacement = ansi('ok');
  replacement.frames.push({data:'\x1b[2J',durationMs:150});
  const bad = install('1.1.0',replacement);
  assert.throws(()=>load(first),/active/);
  assert.throws(()=>view.motion.play({id:'scene',tracks:[frameTrack('flag',load(bad))]}),/control/);
  assert.equal(view.motion.get('scene'),player);
  assert.deepEqual(screen.snapshot(),scene.frames[0]);
  store.rollback(id,{sha256:first});
  assert.deepEqual(load(first),scene);
  assert.throws(()=>load(bad),/active/);
  view.dispose();
  assert.equal(player.status,'cancelled');
});
