import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, Fragment, normalize } from '@lowtolerance/taf';
import { Fragment as ProdFragment, jsx, jsxs } from '@lowtolerance/taf/jsx-runtime';
import { Fragment as DevFragment, jsxDEV } from '@lowtolerance/taf/jsx-dev-runtime';

test('fragments flatten arrays in order and retain zero, empty text and keys', () => {
  assert.equal(Fragment, ProdFragment);
  assert.equal(Fragment, DevFragment);
  const left = jsx('text', { children: [null, false, true, 0, ['A', undefined, '']] }, 0);
  const right = h('text', null);
  const tree = jsxs(Fragment, { children: [left, [false, h(Fragment, null, right)]] });
  assert.deepEqual(normalize(tree), [
    { type: 'text', key: 0, props: { children: ['0', 'A', ''] } },
    { type: 'text', key: undefined, props: { children: [] } },
  ]);
  assert.deepEqual(normalize([0, null, [undefined, false, 'hi']]), ['0', 'hi']);
  assert.deepEqual(normalize(undefined), []);
});

test('components run on each draw with raw children and no key prop', () => {
  const props = Object.freeze({ key: 'child', children: [0, null], title: 'A' });
  let calls = 0;
  function Item(input) {
    ++calls;
    assert.deepEqual(input, { children: props.children, title: 'A' });
    assert.equal(input.children, props.children);
    return h('text', { key: calls }, input.children);
  }
  const tree = jsx(Item, props, 'earlier');
  assert.equal(tree.key, 'child');
  assert.equal(calls, 0);
  assert.deepEqual(normalize(tree), [{ type:'text', key:1, props:{ children:['0'] } }]);
  assert.equal(normalize(tree)[0].key, 2);
  assert.equal(calls, 2);
  assert.deepEqual(h('text', props, 'A', 'B').props.children, ['A', 'B']);
  assert.equal(h('text', props, 0).props.children, 0);
  assert.equal(h('text', props).props.children, props.children);
  assert.equal(Object.hasOwn(h('text').props, 'children'), false);
});

test('normalization rejects unsupported tags, invalid values and asynchronous views', () => {
  assert.throws(() => normalize(h('button')), /Unsupported TAF element: button/);
  assert.throws(() => normalize(h(async () => null)), /synchronous/);
  assert.throws(() => normalize(h(async () => { throw new Error('async failure'); })), /synchronous/);
  assert.throws(() => normalize([{}]), /Expected a TAF element/);
  assert.throws(() => normalize(() => null), /Expected a TAF element/);
});

test('development output matches production and identifies the offending source', () => {
  const at = { fileName: 'screen.tsx', lineNumber: 14, columnNumber: 7 };
  const dev = (type, props) => jsxDEV(type, props, 'k', false, at, undefined);
  const props = { children: 0 };
  assert.deepEqual(normalize(dev('text', props)), normalize(jsx('text', props, 'k')));
  assert.throws(() => normalize(dev('wrong', {})), /wrong at screen\.tsx:14:7/);
  const failure = new Error('missing item');
  assert.throws(() => normalize(dev(() => { throw failure; }, {})),
    { message: 'missing item at screen.tsx:14:7', cause: failure });
});
