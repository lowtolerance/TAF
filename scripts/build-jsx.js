import {buildEmbedded} from "../embedded/compiler.mjs";
// Commit the runnable examples so a terminal host doesn't need a compiler.
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

const check = process.argv.includes('--check');
buildEmbedded(check);
const sources = ['game/app.jsx','social/app.jsx','charts/app.jsx','../src/ui/workspace.jsx', 'harbor-office/app.jsx', 'dispatch/app.jsx', 'components/cell-grid.jsx', 'atlas-jsx/pilot.jsx', 'tinycode/gallery.jsx', 'checklist/app.jsx',
  'logbook/app.jsx', 'surface/app.jsx', 'stepdeck/app.jsx', 'animation/app.jsx', 'harbor/app.jsx', 'light-table/app.jsx','studio/app.jsx','studio/devices.jsx',
  'workbench/app.jsx', 'catalog/app.jsx', 'office/app.jsx', 'office/dialogs.jsx', 'office/deck.jsx',
  '../packages/kit/navigation.jsx', '../packages/kit/document.jsx', '../packages/kit/split.jsx', '../packages/kit/actions.jsx', '../packages/kit/example/post.jsx',
  '../packages/kit/example/app.jsx', '../packages/kit/example/workspace.jsx', '../packages/audio/examples/soundcheck/app.jsx'];
for (const name of sources) {
  const input = new URL('../examples/' + name, import.meta.url);
  const output = new URL(input.href.replace(/\.jsx$/, '.js'));
  const { outputText, diagnostics } = ts.transpileModule(readFileSync(input, 'utf8'), {
    fileName: name,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      jsxImportSource: '@lowtolerance/taf',
      newLine: ts.NewLineKind.LineFeed,
    },
  });
  if (diagnostics.length) {
    throw new Error(name + '\n' + diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  }
  const js = '// Generated from ' + name + ' with npm run build:jsx.\n' + outputText;
  if (check) {
    if (readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== js) {
      throw new Error('Stale output for ' + name + '. Run npm run build:jsx.');
    }
  } else {
    writeFileSync(output, js);
  }
}
