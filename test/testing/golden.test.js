import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import xterm from '@xterm/headless';
import {createElement as h,runView} from '@lowtolerance/taf';
import {assertCleanCapture,assertSnapshot,recordApp,replayApp} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';

function meter(ui) {
  let n = 1;
  return runView(ui,()=>h('column',{},
    h('text',{fg:14},'╓ '+n+' / 2'),
    h('progress',{value:n/2,accessibleLabel:'Count'}),
    h('button',{onActivate:()=>n=2},'Next')));
}

// The checked-in recording pins the presented glyphs, styling, semantics,
// cursor and transport bytes independently of any newly generated capture.
test('ANSI meter matches reviewed frames and independent CP437 terminal playback',async t => {
  const trace = JSON.parse(readFileSync(new URL('fixtures/status-ansi.json',import.meta.url),'utf8'));
  const ansi = await replayApp(meter,trace);
  assertCleanCapture(ansi);
  const term = new xterm.Terminal({cols:12,rows:4,allowProposedApi:true});
  t.after(()=>term.dispose());
  await new Promise(done=>term.write(decodeCP437(Buffer.from(ansi.wireBase64,'base64')),done));
  const row = y=>term.buffer.active.getLine(y).translateToString(true);
  assert.deepEqual([row(0),row(1),row(2),row(3)],['╓ 2 / 2','████████████','  [ Next ]  ','']);
  assert.ok(term.buffer.active.getLine(2).getCell(4).isInverse());
  for (const profile of ['modern','web']) {
    const {trace:other} = await recordApp(meter,{...trace.options,profile,steps:trace.steps});
    for (const [i,point] of other.checkpoints.entries()) {
      const logical = ({wireBase64,...frame})=>frame;
      assertSnapshot(logical(trace.checkpoints[i].snapshot),logical(point.snapshot));
    }
  }
});
