import assert from 'node:assert/strict';
import test from 'node:test';
import {createSurface} from '@lowtolerance/taf';
import {hex} from '@lowtolerance/taf/term/screen';
import {assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import studio from '../examples/studio/app.js';
import {hostFrame,previewFrame} from '../examples/studio/preview.js';

test('Studio projects a prepared preview per host without altering shared source cells',()=>{
  const surface=createSurface(6,1);
  surface.set(0,0,'▀',0,14);
  surface.set(1,0,'▄',12,9);
  surface.set(2,0,'界',hex('ffd052'),hex('182641'));
  const frame=previewFrame({profile:'web',frame:surface.snapshot()});
  const initial=structuredClone(frame);
  const classic=hostFrame(frame,0),indexed=hostFrame(frame,1);
  assert.deepEqual([classic.ch[0],classic.fg[0],classic.bg[0]],['▄',14,0]);
  assert.ok(classic.fg.every(n=>n<=15) && classic.bg.every(n=>n<=7));
  assert.ok(indexed.fg.every(n=>n<=255) && indexed.bg.every(n=>n<=255));
  assert.deepEqual(classic.ch.slice(2,4),['界','']);
  assert.deepEqual(classic.coverage,frame.coverage);
  assert.strictEqual(hostFrame(frame,0),classic);
  assert.strictEqual(hostFrame(frame,1),indexed);
  assert.strictEqual(hostFrame(frame,2),frame);
  assert.strictEqual(hostFrame(frame,3),frame);
  assert.deepEqual(frame,initial);
});

test('Studio changes host colors without changing profile, focus or the inspected app',async()=>{
  let wire,focus;
  const steps=[{resize:[80,25]},{resize:[80,25]},{resize:[80,25]},{key:'c'},{key:'c'},{key:'3'},{key:'q'}];
  const report=await runCapture(studio,{profile:'web',cols:80,rows:25,seed:42,reducedMotion:true},
    ({frame,semantics,exited},i)=>{
      if (exited) return;
      assertAccessible({semantics});
      const text=frame.ch.join('');
      assert.match(text,/TAF STUDIO/);
      assert.match(text,/N Night/);
      assert.match(text,i<4?/Web RGB/:i===4?/ANSI16 \/ CP437/:/UTF-8 RGB/);
      if (i<4) {
        const label=semantics.find(s=>s.focused).label;
        if (!i) focus=label;
        assert.equal(label,focus);
      }
      if (i===1) assert.ok(frame.fg.every(n=>n<=15) && frame.bg.every(n=>n<=7));
      else if (i===2) {
        assert.ok(frame.fg.some(n=>n>15));
        assert.ok(frame.fg.every(n=>n<=255) && frame.bg.every(n=>n<=255));
      } else assert.ok(frame.fg.some(n=>n>255));
      wire.caps.color=[16,256][i] ?? 'truecolor';
      return steps[i];
    },{open(w){wire=w;w.pixels={width:8,height:16};}});
  assertCleanCapture(report);
  assert.equal(report.exited,true);
});
