// Exercise the real launcher with a disposable registry of just these examples.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertAccessible, assertCleanCapture, captureApp, createTestClock} from '@lowtolerance/taf/testing';
import {compileApps} from '../../embedded/portable.mjs';
import {pack} from '../../embedded/protocol.mjs';
import {native, root, sources} from '../../embedded/targets.mjs';

// Only pass the desktop output of compileApps. A data URL needs absolute imports.
export async function portableModule(desktopSource) {
  const js = desktopSource.replace(
    /^(import .+ from )'(@lowtolerance\/taf(?:\/term\/width)?)';/gm,
    (_, prefix, name) => prefix + JSON.stringify(import.meta.resolve(name)) + ';'
  );
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}

function buildShell(dir, header) {
  const win = process.platform === 'win32';
  const exe = join(dir, win ? 'studio.exe' : 'studio');
  // Quoted C includes resolve next to the including file before the -I paths.
  copyFileSync(join(native, 'taf_shell.c'), join(dir, 'taf_shell.c'));
  writeFileSync(join(dir, 'portable_apps.h'), header);
  execFileSync(process.env.CC || (win ? 'gcc' : 'cc'), [
    '-std=c11', '-Wall', '-Wextra', '-Werror', '-O2',
    '-DCONFIG_TAF_A2=1', '-DCONFIG_TAF_I2S=1', '-I', native,
    ...sources.map(file => join(file === 'taf_shell.c' ? dir : native, file)),
    join(root, 'esp32s3/native/studio.c'), '-o', exe,
  ], {stdio:'inherit'});
  return exe;
}

function nativeFrames(exe, index, keys) {
  const names = ['up', 'down', 'left', 'right', 'enter', 'escape', 'tab', 'backtab', 'b', 'home'];
  // The native launcher lists Pedalboard, Tempo light and Presets before portable apps.
  const open = ['home', ...Array(index + 3).fill('down'), 'enter'];
  const trace = [...open, ...keys, 'escape', 'enter'];
  const input = trace.map((key, i) => {
    const code = names.indexOf(key);
    assert.ok(code >= 0, 'Unknown key ' + key);
    return (i + 1) + ' ' + code + '\n';
  }).join('');
  const output = execFileSync(exe, [], {input, encoding:'utf8', timeout:10000});
  const lines = output.trim().split(/\r?\n/);
  assert.equal(lines.length, trace.length + 1);
  const frames = lines.slice(open.length).map(line => Buffer.from(line.split(' ').at(-1), 'hex'));
  assert.deepEqual(frames.at(-1), frames[0], 'Reopening the widget should restore initial state');
  return frames.slice(0, -2);
}

async function check() {
  const read = file => readFileSync(new URL('./portable/' + file, import.meta.url), 'utf8');
  const catalog = JSON.parse(read('catalog.json'));
  const {header, apps} = compileApps(catalog.map(({id}) => {
    assert.match(id, /^[a-z][a-z0-9-]{0,39}$/);
    const name = id + '.jsx';
    return {name, source:read(name)};
  }));
  const dir = mkdtempSync(join(tmpdir(), 'taf-widget-'));
  try {
    const exe = buildShell(dir, header);
    for (const [index, {id, keys}] of catalog.entries()) {
      const app = await portableModule(apps[index].desktop);
      const frames = nativeFrames(exe, index, keys);
      assert.ok(frames.some(frame => !frame.equals(frames[0])), id + ' has an inert demo trace');
      for (const [step, grid] of frames.entries()) {
        const clock = createTestClock();
        const run = app.runWithClock ? ui => app.runWithClock(ui, clock) : app.default;
        const report = await captureApp(run, {
          cols:40, rows:15, mouse:false, clock,
          steps:keys.slice(0, step).map(key => ({key})),
        });
        assertCleanCapture(report);
        assertAccessible(report);
        assert.equal(clock.pending, 0);
        const screen = pack(report.frame);
        assert.equal(grid.length, screen.length);
        const diff = screen.findIndex((value, i) => value !== grid[i]);
        assert.equal(diff, -1, id + ' step ' + step + ' byte ' + diff +
          ' desktop=' + screen[diff] + ' native=' + grid[diff]);
      }
      console.log(id, frames.length, 'matching desktop and native frames, remount passed');
    }
  } finally {
    rmSync(dir, {recursive:true, force:true, maxRetries:5});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await check();
