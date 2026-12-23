import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import ts from 'typescript';

// Keep the original package and its ordinary consumer checks intact. Simulate
// a one-line declaration change only in the second compiler's file reader.
export function checkLegacyView(files, options, {legacy, reader, declaration, optional}) {
  const host = ts.createCompilerHost(options);
  const roots = reader ? [...files, legacy, reader] : [...files, legacy];
  const diagnostics = () => ts.getPreEmitDiagnostics(ts.createProgram(roots, options, host));
  const actual = diagnostics();
  if (!reader) {
    assert.equal(ts.formatDiagnostics(actual, host), '');
    console.log('PASS legacy view');
    return;
  }
  if (!optional) {
    assert.equal(actual.length, 1, ts.formatDiagnostics(actual, host));
    const [error] = actual;
    assert.equal(error.code, 2741);
    assert.equal(resolve(error.file.fileName), resolve(legacy));
    assert.match(ts.flattenDiagnosticMessageText(error.messageText, '\n'), /'canCheckpoint' is missing/);
    console.log('KNOWN RC1: legacy view rejected (TS2741, canCheckpoint)');

    const read = host.readFile;
    host.readFile = path => {
      const text = read(path);
      if (resolve(path) !== resolve(declaration)) return text;
      assert.match(text, /readonly canCheckpoint: boolean;/);
      return text.replace('readonly canCheckpoint: boolean;', 'readonly canCheckpoint?: boolean;');
    };
  }
  const trial = optional ? actual : diagnostics();
  assert.equal(trial.length, 1, ts.formatDiagnostics(trial, host));
  const [changed] = trial;
  assert.equal(resolve(changed.file.fileName), resolve(reader));
  assert.equal(changed.code, 2322);
  assert.match(ts.flattenDiagnosticMessageText(changed.messageText, '\n'), /boolean \| undefined/);
  console.log(optional ? 'PATCHED ARCHIVE' : 'SIMULATION', 'optional field: legacy view and guarded read pass, strict RC1 read fails TS2322');
}
