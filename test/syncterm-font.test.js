import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {fontHeight,patchFont} from '@lowtolerance/taf/term/font';
import {createSyncTermFont} from '@lowtolerance/taf/transport/syncterm-font';
import {createSyncTermAudio} from '@lowtolerance/taf/transport/syncterm-audio';

const base=Uint8Array.from({length:4096},(_,i)=>i*7);
// A small model of the documented CTerm font commands. misplace reproduces the
// documented case where SetFont fills a slot other than its argument.
function fixture(t,{misplace=false,silent=false,files=new Map(),plain=false,occupied=false,linkBytesPerSecond}={}) {
  const wire=[],slots=new Set(occupied?[255]:[]);
  let selected=0,result=99;
  const io=Object.assign(new EventEmitter(),{cols:80,rows:25,caps:makeCaps('ansi'),close(){io.emit('close');},
    write(b) {
      const s=Buffer.from(b).toString('latin1');
      wire.push(s);
      if (silent) return true;
      for (const [seq] of s.matchAll(/\x1b(?:[_P][^\x1b]*\x1b\\|\[[=\d;]* ?[A-Za-z])/g)) {
        let m;
        if ((m=/CTerm:Font:(\d+):(.*)\x1b/.exec(seq))) { assert.equal(Buffer.from(m[2],'base64').length,4096); slots.add(+m[1]); }
        else if ((m=/C;S;([^;]+);(.*)\x1b/.exec(seq))) files.set(m[1],Buffer.from(m[2],'base64'));
        else if ((m=/C;SetFont;(\d+);(.*)\x1b/.exec(seq))) { if (files.has(m[2])) slots.add(misplace?48:+m[1]); }
        else if ((m=/C;L;(.*)\x1b/.exec(seq))) {
          const f=files.get(m[1]);
          const line=f?m[1]+'\t'+createHash('md5').update(f).digest('hex')+'\n':'';
          queueMicrotask(()=>io.emit('data',Buffer.from('\x1b_SyncTERM:C;L\n'+line+'\x1b\\')));
        } else if ((m=/\[0;(\d+) D/.exec(seq))) { if (+m[1]<48 || slots.has(+m[1])) { selected=+m[1]; result=0; } else result=1; }
        else if (seq==='\x1b[=1n') { const r=`\x1b[=1;48;${result};${selected};0;0;0n`; queueMicrotask(()=>io.emit('data',Buffer.from(r))); }
      }
      return true;
    }});
  const session=new TerminalSession(io,{plain,linkBytesPerSecond});
  t.after(()=>session.close());
  return {io,session,wire,files,selected:()=>selected};
}

test('patchFont redraws only named glyphs and rejects fallbacks',()=>{
  const rows=Array(16).fill('#......#');
  const next=patchFont(base,{'≡':rows});
  assert.deepEqual([...next.slice(0xf0*16,0xf1*16)],Array(16).fill(0x81));
  for (let i=0;i<4096;i++) if (i<0xf0*16 || i>=0xf1*16) assert.equal(next[i],base[i]);
  for (const key of ['★','ab','','\x1b']) assert.throws(()=>patchFont(base,{[key]:rows}),RangeError);
  assert.throws(()=>patchFont(base,{A:rows.slice(1)}),RangeError);
  assert.throws(()=>fontHeight(new Uint8Array(4095)),RangeError);
});
test('denied, plain and unanswered sessions keep the original font',async t=>{
  const a=fixture(t);
  assert.equal((await createSyncTermFont(a.session,{fonts:base})).active,false);
  assert.deepEqual(a.wire,[]);
  const b=fixture(t,{plain:true});
  assert.equal((await createSyncTermFont(b.session,{granted:true,fonts:base})).active,false);
  assert.deepEqual(b.wire,[]);
  const c=fixture(t,{silent:true});
  assert.equal((await createSyncTermFont(c.session,{granted:true,fonts:base,timeout:5})).active,false);
  assert.deepEqual(c.wire,['\x1b[=1n']);
  await assert.rejects(createSyncTermFont(c.session,{granted:true,fonts:[base,base]}),RangeError);
});
test('inline upload is confirmed, yields to doors and restores on dispose',async t=>{
  const {session,wire,selected,io}=fixture(t);
  const font=await createSyncTermFont(session,{granted:true,fonts:base});
  assert.equal(font.active,true);
  assert.equal(selected(),255);
  assert.ok(!wire.join('').includes('SyncTERM:C;'));
  const door=session.openRaw(()=>{});
  assert.equal(selected(),0);
  await door.close();
  assert.equal(selected(),255);
  io.emit('data',Buffer.from('k'));
  assert.deepEqual(session.queue.map(k=>k.ch),['k']);
  font.dispose();font.dispose();
  assert.equal(selected(),0);
  assert.equal(font.active,false);
});
test('cache uploads once, then reuses a matching file',async t=>{
  const files=new Map();
  for (const uploads of [1,0]) {
    const {session,wire}=fixture(t,{files});
    const font=await createSyncTermFont(session,{granted:true,fonts:base,cache:true});
    assert.ok(font.active);
    assert.equal(wire.join('').split('C;S;').length-1,uploads);
    assert.ok(!wire.join('').includes('CTerm:Font'));
  }
});
test('a misplaced SetFont falls back to the explicit slot',async t=>{
  const {session,wire,selected}=fixture(t,{misplace:true});
  const font=await createSyncTermFont(session,{granted:true,fonts:base,cache:true});
  assert.ok(font.active);
  assert.equal(selected(),255);
  assert.ok(wire.join('').includes('CTerm:Font:255:'));
});
test('fonts and audio share one session',async t=>{
  const {session,io,selected}=fixture(t);
  const pending=createSyncTermAudio(session,{granted:true,consent:true,sounds:{ping:{synth:{wave:'sine',freq:880}}}});
  io.emit('data',Buffer.from('\x1b[=7;100;1n'));
  const audio=await pending;
  const font=await createSyncTermFont(session,{granted:true,fonts:base,cache:true});
  assert.ok(audio.play('ping').active && font.active);
  assert.equal(selected(),255);
  font.dispose();audio.dispose();
});
test('the CLI flag uploads a file and restores the font on exit',{timeout:30000},async t=>{
  const {spawn}=await import('node:child_process');
  const {mkdtempSync,rmSync,writeFileSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'taf-font-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'my.f16'),base);
  writeFileSync(join(dir,'app.mjs'),'export default async ui => { ui.screen.put(0,0,"READY",{}); ui.flush(); await ui.key(); };\n');
  const child=spawn(process.execPath,['src/dev/cli.js','start',join(dir,'app.mjs'),'--profile','ansi','--syncterm-font',join(dir,'my.f16')],
    {cwd:new URL('../',import.meta.url),stdio:'pipe'});
  t.after(()=>child.kill());
  let output='',errors='',stage=0;
  child.stderr.on('data',b=>{errors+=b;});
  child.stdout.on('data',b=>{
    output+=b.toString('latin1');
    if (stage===0 && output.includes('\x1b[=1n')) { stage=1; child.stdin.write('\x1b[=1;48;99;0;0;0;0n'); }
    else if (stage===1 && output.includes('\x1b[0;255 D\x1b[=1n')) { stage=1.5; child.stdin.write('\x1b[=1;48;1;0;0;0;0n'); }
    else if (stage===1.5 && output.includes('CTerm:Font:255:')) { stage=2; child.stdin.write('\x1b[=1;48;0;255;0;0;0n'); }
    else if (stage===2 && output.includes('READY')) { stage=3; child.stdin.write('q'); }
  });
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  assert.equal(code,0,errors);
  assert.equal(stage,3,errors);
  assert.ok(output.includes('CTerm:Font:255:'+Buffer.from(base).toString('base64')));
  assert.ok(output.lastIndexOf('\x1b[0;0 D')>output.indexOf('READY'));
});
test('occupied slots and constrained links cannot receive uploads',async t=>{
  for (const options of [{occupied:true},{linkBytesPerSecond:1024}]) {
    const f=fixture(t,options);
    const font=await createSyncTermFont(f.session,{granted:true,fonts:base,cache:true});
    assert.equal(font.active,false);
    assert.equal(f.selected(),0);
    assert.doesNotMatch(f.wire.join(''),/CTerm:Font|C;S;/);
  }
});

test('cache listings serialize and a second font cannot take over the session',async t=>{
  const {cacheQuery}=await import('../src/session/control-port.js');
  const {session}=fixture(t);
  let release;
  const gate=cacheQuery(session,()=>new Promise(resolve=>{release=resolve;}));
  const settings={granted:true,fonts:base,cache:true};
  const first=createSyncTermFont(session,settings);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await createSyncTermFont(session,settings)).active,false);
  release();
  await gate;
  const font=await first;
  assert.ok(font.active);
  font.dispose();
});
