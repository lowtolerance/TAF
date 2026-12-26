import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement as h, createView, Fragment, normalize } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

// Skip only the compiler checks when running the dependency-free checkout.
const ts = await import('typescript').then(m => m.default).catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
});

for (const mode of ['ReactJSX', 'ReactJSXDev']) {
  test(`TypeScript ${mode} emits runnable TAF components`, {
    skip: ts ? false : 'Install the TypeScript dev dependency to compile JSX',
  }, async t => {
    // Stay under the package root so Node resolves the package's own exports.
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const outDir = mkdtempSync(join(dir, '.build-'));
    t.after(() => rmSync(outDir, { recursive: true, force: true }));
    const program = ts.createProgram([join(dir, 'example.tsx'), join(dir, 'types.tsx')], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      lib: ['lib.es2022.d.ts'],
      types: [], // UI-only imports do not require Node or DOM declarations.
      jsx: ts.JsxEmit[mode],
      jsxImportSource: '@lowtolerance/taf',
      rootDir: dir, outDir, strict: true, noEmitOnError: true,
    });
    const result = program.emit();
    const host = ts.createCompilerHost(program.getCompilerOptions());
    assert.equal(ts.formatDiagnostics(result.diagnostics, host), '');
    assert.equal(result.emitSkipped, false);

    const built = await import(pathToFileURL(join(outDir, 'example.js')));
    const plain = h(Fragment, null, h('text', null, 'Signal'), h('text', null, 0));
    assert.deepEqual(normalize(built.sample()), normalize(plain));
    assert.deepEqual(normalize(built.plain()), normalize(h('text', null, 'Signal')));
    assert.deepEqual(normalize(built.tile()), normalize(
      h('box', { w: 6, h: 3, kind: 'single' }, h('text', null, 'Hi'))));
    const props = Object.freeze({ fg: 0, key: 'from-spread' });
    assert.deepEqual(normalize(built.spread(props)),
      normalize(h('text', { fg: 0, key: 'b' }, 'Two')));
    assert.equal(built.earlyKey(props).key, 'from-spread');
    assert.equal(built.earlyKey({}).key, 'a');
    const frame = { cols: 1, rows: 1, ch: ['x'], fg: [7], bg: [0], at: [0] };
    const [box] = normalize(built.picture(frame));
    assert.equal(box.props.children[1].props.frame, frame);
    let joins = 0;
    const screen = new Screen(32, 4);
    const view = createView({pointer:true, motion:{mode:'off'}});
    t.after(() => view.motion.dispose());
    view.draw(screen, built.lobby(() => { joins++; }));
    assert.match(screen.ch.join(''), /Finch/);
    assert.equal(view.describe().find(item => item.focused)?.label, 'Friend actions');
    for (const action of ['press', 'release']) {
      await view.dispatchPointer({kind:'pointer', action, revision:view.revision,
        row:3, col:1, button:0, deltaRows:0, shift:false, ctrl:false, alt:false});
    }
    assert.equal(joins, 1);
    await view.dispatch({name:'enter'});
    assert.equal(joins, 2);
    const cells = [];
    const grid = new Screen(7,3);
    grid.put(3,1,'X');
    const canvas = built.canvas(grid.snapshot(),(col,row) => cells.push([col,row]));
    view.draw(screen,canvas);
    assert.equal(screen.get(4,2).ch,'X');
    for (const action of ['press','release'])
      await view.dispatchPointer({kind:'pointer', action, revision:view.revision,
        row:2, col:4, button:0, deltaRows:0, shift:false, ctrl:false, alt:false});
    await view.dispatch({name:'enter'});
    assert.deepEqual(cells,[[3,1],[0,0]]);
    assert.throws(() => normalize(built.invalid()),
      mode === 'ReactJSXDev' ? /broken at .*example\.tsx:\d+:\d+/ : /^Error: broken$/);
  });
}
