import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Screen } from '@lowtolerance/taf/term/screen';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import { charWidth } from '@lowtolerance/taf/term/width';
import { demos } from '../examples/tinycode/demos.js';
import {
  WIDTH, HEIGHT, FRAMES, FPS, MAX_PLOTS, byteLength, defineDemo, renderFrame, wrapFrame,
} from '../examples/tinycode/engine.js';

// Original pilot recordings on TAF a296f1b. Hash all 160 complete grids
// in playback order, including the gray-on-black spaces between plots.
const recordings = [
  {
    name: 'Phase Shift',
    source: "for(let x=0;x<w;x++)for(let i=0;i<7;i++)p(x,8+5*S(x/10+a+i*.3)+2*C(x/6-2*a),'░▒▓█▓▒░'[i],[4,12,14,15,13,9,1][i])",
    bytes: 126,
    sha256: 'a45f6cd1eac5d63785858bf24a051e52032fc50207c64dbdd4f013c8144dbcc9',
  },
  {
    name: 'Orbit Bloom',
    source: "for(let i=0;i<512;i++)p(31.5+29*C(i/81.5+a)*S(i/27.16-a),8.5+7.5*S(i/81.5+a)*S(i/27.16-a),'░▒▓█'[i%4],9+(i>>5)%7)",
    bytes: 121,
    sha256: '1f9f1f9bb8195f1fb6e47cfb1809f15e252fb69cc7281c89300cb0fca7a8c231',
  },
];

for (const ref of recordings) {
  test(`${ref.name} matches its full recording and seeks without playback`, () => {
    const demo = demos.find(d => d.name === ref.name);
    assert.equal(demo.version, 1);
    assert.equal(demo.source, ref.source);
    assert.equal(demo.bytes, ref.bytes);
    const stage = new Screen(WIDTH, HEIGHT);
    const hash = createHash('sha256');
    const saved = new Map();
    for (let f = 0; f < FRAMES; f++) {
      assert.equal(renderFrame(demo, f, stage), stage);
      const {cols, rows, ch, fg, bg, at} = stage;
      hash.update(JSON.stringify([cols, rows, ch, [...fg], [...bg], [...at]]));
      if ([0, 8, 71, 159].includes(f)) saved.set(f, stage.snapshot());
    }
    assert.equal(hash.digest('hex'), ref.sha256);
    for (const f of [71, 0, 159, 8, 160, -1]) {
      assert.deepEqual(renderFrame(demo, f).snapshot(), saved.get(wrapFrame(f)), `frame ${f}`);
    }
  });
}

test('the sketch sees only the wrapped frame, stage dimensions and drawing helpers', () => {
  assert.deepEqual([WIDTH, HEIGHT, FRAMES, FPS], [64, 18, 160, 20]);
  for (const [input, f] of [[-321, 159], [-1, 159], [0, 0], [160, 0], [328, 8]]) {
    renderFrame({draw(args) {
      const {p, ...rest} = args;
      assert.equal(typeof p, 'function');
      assert.deepEqual(rest, {w:64, h:18, f, t:f/20, a:2*Math.PI*f/160, S:Math.sin, C:Math.cos});
    }}, input);
  }
  for (const f of [0.5, Infinity, NaN, '0', 2**53]) assert.throws(() => wrapFrame(f), RangeError);
  assert.throws(() => renderFrame(demos[0], 0, new Screen(80, 24)), /64×18/);
});

test('round, clip and overwrite both glyph and style, then clear the reused target', () => {
  const stage = renderFrame({draw({p}) {
    p(-0.5, 0, 'a', 1, 2);
    p(-0.51, 0, 'b', 2);
    p(63.49, 17.49, 'c', 3);
    p(63.5, 17, 'd', 4);
    p(0, 17.5, 'e', 5);
    p(2, 1.5, 'f', 6, 5);
    p(2, 2, '█', 15, 7);
  }}, 0);
  assert.deepEqual(stage.get(0, 0), {ch:'a', fg:1, bg:2, at:0});
  assert.deepEqual(stage.get(63, 17), {ch:'c', fg:3, bg:0, at:0});
  assert.deepEqual(stage.get(2, 2), {ch:'█', fg:15, bg:7, at:0});
  assert.equal(stage.ch.filter(g => g !== ' ').length, 3);
  stage.set(3, 4, 'X', 7, 3, 16);
  renderFrame({draw() {}}, 1, stage);
  assert.ok(stage.ch.every(g => g === ' '));
  assert.ok(stage.fg.every(c => c === 7));
  assert.ok(stage.bg.every(c => c === 0));
  assert.ok(stage.at.every(c => c === 0));
});

test('all printable CP437 characters plot as single, reversible cells', () => {
  const printable = decodeCP437(Uint8Array.from({length:256}, (_, i) => i)).replace(/[\x00-\x1f\x7f]/g, '');
  const stage = renderFrame({draw({w, p}) {
    for (let i = 0; i < printable.length; i++) p(i % w, Math.floor(i/w), printable[i], 0);
  }}, 0);
  const result = stage.ch.slice(0, printable.length).join('');
  assert.equal(result, printable);
  assert.ok([...result].every(g => charWidth(g) === 1));
  assert.equal(decodeCP437(encodeCP437(result)), result);
});

test('reject invalid coordinates, glyphs and palette indices, even offstage', () => {
  const plot = (...args) => renderFrame({draw: ({p}) => p(...args)}, 0);
  for (const n of [NaN, Infinity, -Infinity, '0', null]) {
    assert.throws(() => plot(n, 1, 'A', 0), /coordinates/);
    assert.throws(() => plot(0, n, 'A', 0), /coordinates/);
  }
  for (const g of ['', 'ab', '\n', '\x1b', '\x7f', '\x9b', '→', '雪', '\u0301', '🦊', 1]) {
    assert.throws(() => plot(-1, 0, g, 0), /glyph/);
  }
  for (const n of [-1, 16, 1.5, '1', NaN, null]) {
    assert.throws(() => plot(1, 1, 'A', n), /palette/);
    assert.throws(() => plot(1, 1, 'A', 0, n), /palette/);
  }
  assert.throws(() => plot(1, 1, 'A', 0, 8), /palette/);
});

test('budget every plot, including clipped plots, and reset on the next frame', () => {
  assert.equal(MAX_PLOTS, 2048);
  const demo = {draw({p, f}) {
    for (let i = 0; i < MAX_PLOTS + f; i++) p(-1, 0, ' ', 0);
  }};
  const stage = renderFrame(demo, 0);
  assert.throws(() => renderFrame(demo, 1, stage), /Plot limit/);
  renderFrame(demo, 0, stage);
});

test('count the exact method body in UTF-8, including whitespace and comments', () => {
  const metadata = {name:'Example', credit:'Tests', parent:'rev-1'};
  const demo = defineDemo({...metadata, draw({p}) { p(0,0,'█',7) /* hi */ }});
  assert.equal(demo.parent, 'rev-1');
  assert.equal(demo.source, " p(0,0,'█',7) /* hi */ ");
  assert.equal(demo.bytes, Buffer.byteLength(demo.source));
  assert.equal(byteLength('A\r\nB\r█'), 7);
  assert.throws(() => defineDemo({...metadata, draw:demo.source}), TypeError);
  assert.throws(() => defineDemo({...metadata, async draw() {}}), TypeError);
  const below = defineDemo({...metadata, draw() {/*█████████████████████████████████████████████*/}});
  const limit = defineDemo({...metadata, draw() {/*█████████████████████████████████████████████!*/}});
  assert.equal(below.bytes, 139);
  assert.equal(limit.bytes, 140);
  assert.throws(() => defineDemo({...metadata, draw() {/*█████████████████████████████████████████████!!*/}}), /140/);
});
