import assert from 'node:assert/strict';
import { createEventDecoder, type DecodedEvent, type Layout } from './events.js';
import { clip, measure } from './measure.js';
import type { KeyInput } from '@lowtolerance/taf/term/input';

const frame: Layout = {revision:1, cols:80, rows:25};
const delivered: (string | number | KeyInput)[] = [];
function dispatch(event: DecodedEvent) {
  if (event.kind === 'key') return delivered.push(event.key);
  if (frame.revision !== event.revision) return;
  if (event.kind === 'paste') {
    const runs = measure(event.text, {encoding:'utf8', width:'grapheme'});
    return delivered.push(clip(runs, 3));
  }
  const step: number = event.action === 'wheel' ? event.deltaRows : event.button;
  delivered.push(step);
}
const input = createEventDecoder(dispatch, () => frame, {pointer:'sgr', bracketedPaste:true});
input.write('\x1b[200~A👩🏽‍💻B\x1b[201~\x1b[<65;80;25M\r');
assert.deepEqual(delivered, ['A👩🏽‍💻', 1, {name:'enter'}]);
input.reset();

function legacyKey(event: DecodedEvent): KeyInput {
  // @ts-expect-error Only narrowed key events can enter a legacy key reader.
  return event.key;
}
