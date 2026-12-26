import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeCP437 } from '@lowtolerance/taf/term/cp437';
import { measure, clip } from './measure.js';

const utf8 = {encoding: 'utf8', width: 'grapheme'};
const cp437 = {encoding: 'cp437', width: 'grapheme'};

test('UTF-16 offsets and cell widths survive decomposed and joined input', () => {
  const text = 'e\u0301界👩🏽‍💻!';
  const runs = measure(text, utf8);
  assert.deepEqual(runs, [
    {start: 0, end: 2, display: 'e\u0301', cells: 1},
    {start: 2, end: 3, display: '界', cells: 2},
    {start: 3, end: 10, display: '👩🏽‍💻', cells: 2},
    {start: 10, end: 11, display: '!', cells: 1},
  ]);
  const {start, end} = runs[2];
  assert.equal(text.slice(0, start) + text.slice(end), 'e\u0301界!');
});

test('a partial wide cluster stops clipping even if the next letter fits', () => {
  for (const wide of ['界', '𠀀', '🇺🇳', '1️⃣', '❤️', '👨‍👩‍👧‍👦', '👍🏽']) {
    const runs = measure('Ω' + wide + 'z', utf8);
    assert.deepEqual([0, 1, 2, 3, 4].map(n => clip(runs, n)),
      ['', 'Ω', 'Ω', 'Ω' + wide, 'Ω' + wide + 'z']);
  }
});

test('CP437 maps one glyph per cluster without shifting source offsets', () => {
  const text = 'e\u0301界👩🏽‍💻╭→';
  const runs = measure(text, cp437);
  assert.deepEqual(runs.map(({start, end}) => text.slice(start, end)), ['e\u0301', '界', '👩🏽‍💻', '╭', '→']);
  assert.equal(clip(runs, 5), 'é??┌>');
  for (let n = 0; n <= runs.length; n++) assert.equal(encodeCP437(clip(runs, n)).length, n);
});

test('standalone marks, controls and broken surrogates use printable fallbacks', () => {
  for (const profile of [utf8, cp437]) {
    assert.equal(clip(measure('\u0301\x1b\r\n\ud800\u202eA', profile), 6), '?????A');
    assert.deepEqual(measure('', profile), []);
  }
});

test('invalid profiles and cell budgets are rejected', () => {
  assert.throws(() => measure('A', {...utf8, encoding: 'other'}), TypeError);
  assert.throws(() => measure('A', {...utf8, width: 'legacy'}), TypeError);
  for (const n of [-1, 1.5, Infinity, NaN]) assert.throws(() => clip([], n), RangeError);
});
