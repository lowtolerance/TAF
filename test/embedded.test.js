import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {Screen,REVERSE,BOLD,rgb} from '@lowtolerance/taf/term/screen';
import {deviceKey,deviceProfile,deviceProfiles,simulateFrame} from '@lowtolerance/taf/embedded';
import {assertAccessible,captureApp} from '@lowtolerance/taf/testing';
import {panelLink} from '../embedded/host.mjs';
import {pack,crc16,packet,encodeGrid,reports,ACK,RESYNC,KEY,FULL,DELTA} from '../embedded/protocol.mjs';
import demo from '../examples/panel/app.js';

test('device geometry, controls and rendered state agree across the seven presets',async()=>{
  assert.throws(()=>deviceProfile('unknown'),RangeError);
  assert.equal(deviceKey('__proto__'),undefined);
  assert.equal(deviceKey('cw').name,'down');
  assert.equal(deviceKey('ccw').name,'up');
  assert.equal(deviceKey('select').name,'enter');
  assert.equal(deviceKey('back').name,'escape');
  assert.equal(deviceKey('previous').name,'backtab');
  assert.equal(deviceProfiles.length,7);
  assert.throws(()=>deviceProfiles[0].display.color=256);
  for (const p of deviceProfiles) {
    assert.equal(p,deviceProfile(p.id));
    const {cols,rows}=p;
    assert.ok(cols*p.cellWidth<=p.width && rows*p.cellHeight<=p.height);
    const report=await captureApp(demo,{cols,rows,steps:[{key:'down'},{key:'enter'}]});
    assertAccessible(report);
    assert.match(report.text,/Echo +OFF/);
    const frame=simulateFrame(report.frame,p);
    assert.notEqual(frame.ch,report.frame.ch);
    assert.equal(frame.ch.length,cols*rows);
    if (p.mono) assert.ok([...frame.fg,...frame.bg].every(c=>c===0 || c===15));
  }
});

test('packed glyphs keep cell positions, bright colors, reverse and cursor without mutations',()=>{
  const s=new Screen(40,15);
  s.set(0,0,'╭',1,0,BOLD);
  s.set(1,0,'A',2,3,REVERSE);
  s.set(2,0,'界',rgb(255,85,85),0);
  s.set(3,0,'',15,0);
  s.set(4,0,'\x1b',15,0);
  s.set(39,14,'▀',7,0);
  s.showCursor(39,14);
  const frame={...s.snapshot(),cursor:s.cursor};
  const out=pack(frame);
  assert.equal(out.length,1200);
  assert.deepEqual([...out.subarray(0,10)],[218,9,65,0x23,63,9,32,15,32,15]);
  assert.deepEqual([...out.subarray(-2)],[223,0x70]);
  assert.equal(frame.ch[0],'╭');
  assert.equal(frame.cursor.visible,true);
  assert.throws(()=>simulateFrame(frame,deviceProfile('square')),RangeError);
});

test('a repeated frame is silent, sparse updates use runs and dense ones revert to full',()=>{
  const a=Buffer.alloc(1200);
  assert.equal(encodeGrid(a,a,1),undefined);
  const b=Buffer.from(a);
  b[1199]=3;
  const d=encodeGrid(b,a,2);
  assert.deepEqual(d,packet(DELTA,2,Buffer.of(87,2,1,0,0,3)));
  b.fill(12);
  assert.deepEqual(encodeGrid(b,a,3),packet(FULL,3,b));
});

test('a damaged or partial report cannot synthesize keys or hide later packets',()=>{
  assert.equal(crc16(Buffer.from('123456789')),0x29b1);
  const got=[],parse=reports((...r)=>got.push(r));
  const a=packet(ACK,4),b=packet(KEY,4,Buffer.of(5));
  const bad=Buffer.from(b);
  bad[8]=1;
  parse(Buffer.concat([Buffer.alloc(8192,84),a.subarray(0,6),a,bad,packet(KEY,4,Buffer.of(8))]));
  for (const byte of b) parse([byte]);
  assert.deepEqual(got,[[ACK,4,undefined],[KEY,4,'back']]);
});

test('only matching ACK advances the baseline, resync restores state even while idle',async()=>{
  const sent=[],keys=[];
  const link=panelLink({send:p=>sent.push(p),key:k=>keys.push(k.name),fail:assert.fail});
  const s=new Screen(40,15);
  const first=link.present(s.snapshot());
  link.input(packet(ACK,2));
  link.input(packet(KEY,1,Buffer.of(4)));
  s.put(3,4,'Change');
  const second=link.present(s.snapshot());
  assert.equal(sent.length,1);
  link.input(packet(ACK,1));
  await first;
  assert.equal(sent[1][3],DELTA);
  link.input(packet(RESYNC,1));
  assert.equal(sent[2][3],FULL);
  link.input(packet(ACK,2));
  await second;
  link.input(packet(KEY,1,Buffer.of(5)));
  link.input(packet(KEY,2,Buffer.of(4)));
  assert.deepEqual(keys,['enter']);
  await link.present(s.snapshot());
  assert.equal(sent.length,3);
  link.input(packet(RESYNC,0));
  assert.deepEqual(sent[3],packet(FULL,3,pack(s.snapshot())));
  link.input(packet(ACK,3));
  link.close();
});

test('loss retries a bounded number of times then reports the disconnect',async()=>{
  const sent=[];
  let failure;
  const link=panelLink({send:p=>sent.push(p),key:assert.fail,fail:e=>failure=e,timeout:10});
  await assert.rejects(link.present(new Screen(40,15).snapshot()),/three retries/);
  assert.match(failure.message,/acknowledgement/);
  assert.equal(sent.length,4);
  for (const p of sent) assert.deepEqual(p,sent[0]);
});

test('real CLI, development worker and duplex device stream round-trip a button', {timeout:15000},async t=>{
  const child=spawn(process.execPath,['embedded/panel.mjs','--stdio'],{stdio:['pipe','pipe','pipe']});
  t.after(()=>child.kill());
  let log='';
  child.stderr.on('data',c=>log+=c);
  const exit=once(child,'close');
  let buffered=Buffer.alloc(0),count=0;
  for await (const chunk of child.stdout) {
    buffered=Buffer.concat([buffered,chunk]);
    while (buffered.length>=10 && buffered.length>=10+buffered.readUInt16LE(6)) {
      const p=buffered.subarray(0,10+buffered.readUInt16LE(6));
      buffered=buffered.subarray(p.length);
      assert.equal(crc16(p.subarray(0,-2)),p.readUInt16LE(p.length-2));
      const id=p.readUInt16LE(4);
      assert.equal(p[3],count ? DELTA : FULL);
      // ACK and a tap may arrive in the very same USB read.
      child.stdin.write(Buffer.concat([packet(ACK,id),packet(KEY,id,Buffer.of(count++===0?4:5))]));
    }
  }
  const [status]=await exit;
  assert.equal(status,0,log);
  assert.equal(count,2);
});

test('character LCD is fixed at 16x2 and leaves browser minimums intact',async t=>{
  const {openPreviewSession}=await import('@lowtolerance/taf/dev');
  const {cols,rows,display}=deviceProfile('lcd');
  const options={entry:'examples/panel/app.js',cols,rows,onFrame(){}};
  await assert.rejects(openPreviewSession(options),{code:'TAF_OPTIONS'});
  await assert.rejects(openPreviewSession({...options,display:{...display,pointer:true}}),{code:'TAF_OPTIONS'});
  const lcd=await openPreviewSession({...options,display});
  t.after(()=>lcd.close());
  assert.equal(lcd.resize(80,25),false);
  const frame=new Screen(16,2);
  frame.put(0,0,'OK █');
  const view=simulateFrame(frame.snapshot(),deviceProfile('lcd'));
  assert.equal(view.ch.slice(0,4).join(''),'OK ?');
  assert.ok(view.fg.every(c=>c===0));
  assert.ok(view.bg.every(c=>c===15));
});
