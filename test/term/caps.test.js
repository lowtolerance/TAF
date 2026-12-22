import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCaps, capsForTerm } from '@lowtolerance/taf/term/caps';

test('makeCaps rejects unknown and inherited names without guessing an encoding', () => {
  assert.throws(() => makeCaps('modren'), /Unknown terminal profile "modren".*modern/);
  for (const name of ['', 'ANSI', '__proto__', 'constructor', 'toString', null, ['ansi']])
    assert.throws(() => makeCaps(name, {encoding:'utf8'}), RangeError);
});

test('the omitted profile, explicit profiles, overrides and TERM detection still work', () => {
  assert.equal(makeCaps().name, 'ansi');
  assert.equal(makeCaps(undefined, {color:256}).color, 256);
  for (const name of ['web','modern','ansi']) {
    const caps = makeCaps(name);
    assert.equal(caps.name, name);
    assert.equal(caps.decode(caps.encode('Café')), 'Café');
  }
  assert.equal(capsForTerm('SyncTERM').encoding, 'cp437');
  assert.equal(capsForTerm('xterm-256color').color, 256);
});
