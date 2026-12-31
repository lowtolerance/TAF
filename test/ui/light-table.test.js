import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  assertAccessible, assertCleanCapture, assertSnapshot, captureApp, diffSnapshots, recordApp, replayApp, snapshotCapture,
} from '@lowtolerance/taf/testing';
import {decodeCP437,encodeCP437} from '@lowtolerance/taf/term/cp437';
import lightTable from '../../examples/light-table/app.js';

for (const profile of ['ansi','web']) {
  test('Light Table keeps the marker above the ridge and changes the light on '+profile,async ()=>{
    const {trace,capture} = await recordApp(lightTable,{
      profile,cols:40,rows:14,inspect:true,
      steps:[{advance:7000},{key:'m'},{advance:3000},{key:'enter'},{resize:[80,25]}],
    });
    const [start,summit,still,held,night] = trace.checkpoints.map(c=>c.snapshot);
    assert.equal(diffSnapshots(start,summit).changedCells,2);
    assertSnapshot(still,held);
    assert.ok(diffSnapshots(held,night).changedCells>300);
    assert.equal(capture.frame.ch.filter(c=>c==='■').length,1);
    assert.match(capture.text,/LIGHT TABLE.+North Pass/);
    assert.match(capture.text,/Night +\/ +Summit 2,080 m at km 7/);
    assert.match(capture.text,/0 km.+6 km.+12 km/);
    assertAccessible(capture,{focus:'N Dawn',actions:['N Dawn','M Walk','Q Quit'],motion:'full'});
    assertCleanCapture(capture);
    const replay = await replayApp(lightTable,trace);
    assertSnapshot(snapshotCapture(capture),snapshotCapture(replay));
    assertCleanCapture(replay);
    if (profile==='ansi') {
      const wire = decodeCP437(Buffer.from(capture.wireBase64,'base64'));
      assert.match(wire,/[▀▄]/);
      assert.match(wire,/■/);
      assert.doesNotMatch(wire,/\x1b\[[\d;]*(?:38|48);[25];|\x1b(?:P|_G)/);
      assert.equal(decodeCP437(encodeCP437(capture.text)),capture.text);
    }
  });
}

test('Light Table settles at the summit with reduced motion and keeps keyboard and touch equivalent',async ()=>{
  const options = {cols:40,rows:14,reducedMotion:true,inspect:true};
  const start = await captureApp(lightTable,options);
  const traditional = await captureApp(lightTable,{...options,profile:'ansi'});
  // A lower half may need the bright ink on CP437. Compare identical
  // silhouette, marker, controls, cursor and semantics across the two palettes.
  const shape = capture=>{
    const {frame}=capture;
    const ch=frame.ch.map(c=>c==='▄'?'▀':c);
    const plot=i=>i%40>0 && i%40<39 && i>=40 && i<440;
    const fg=frame.fg.map((c,i)=>plot(i) && '▀█'.includes(ch[i]) ? 7 : c);
    const bg=frame.bg.map((c,i)=>plot(i) ? 0 : c===14 ? 6 : c);
    return snapshotCapture({...capture,frame:{...frame,ch,fg,bg}});
  };
  assertSnapshot(shape(start),shape(traditional));
  assert.ok(traditional.frame.fg.every(c=>c<=15) && traditional.frame.bg.every(c=>c<=7));
  assert.equal(traditional.frame.fg[41],4);
  assert.ok(start.frame.fg[41]>=0x1000000);
  assertCleanCapture(traditional);
  const summit = start.frame.ch.indexOf('■');
  assert.deepEqual([summit%40,Math.floor(summit/40)],[23,3]);
  assertAccessible(start,{focus:'N Night',motion:'reduced'});
  assert.doesNotMatch(start.text,/M Still|M Walk/);
  const light = start.frame.ch.join('').indexOf('N Night');
  assert.ok(light>0);
  const at = [light%40,Math.floor(light/40)];
  const [still,key,click,tap] = await Promise.all([{advance:9000},{key:'enter'},{click:at},{tap:at}]
    .map(step=>captureApp(lightTable,{...options,steps:[step]})));
  assertSnapshot(snapshotCapture(start),snapshotCapture(still));
  for (const other of [click,tap]) assertSnapshot(snapshotCapture(key),snapshotCapture(other));
  for (const result of [start,still,key,click,tap]) assertCleanCapture(result);
});

test('Light Table describes the terrain on a plain terminal and exits below the minimum size',async ()=>{
  const plain = await captureApp(lightTable,{profile:'ansi',plain:true,steps:[{key:'n'}]});
  assert.match(plain.text,/North Pass at night.+420 m.+2,080 m.+520 m/);
  assert.doesNotMatch(plain.text,/\x1b|M Still|M Walk/);
  assertCleanCapture(plain);
  const small = await captureApp(lightTable,{cols:32,rows:10,steps:[{key:'q'}]});
  assert.match(small.text,/Resize to 40x14/);
  assert.equal(small.exited,true);
  assertCleanCapture(small);
});
