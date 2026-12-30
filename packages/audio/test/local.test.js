import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { createLocalAudio, defineBank } from '../src/index.js';
import { findPlayer } from '../src/speaker.js';

const bank = defineBank({tone:{synth:{wave:'sine',freq:500,hold:.4,decay:.05}}});
async function until(ready) {
  for (let n = 0; n < 300; n++) {
    if (ready()) return;
    await new Promise(done => setTimeout(done,20));
  }
  assert.fail('Local output did not settle');
}

test('the mixer keeps real time while the app is busy', async () => {
  const dir = mkdtempSync(join(tmpdir(),'taf-audio-')), file = join(dir,'out.raw');
  let audio;
  try {
    // Stand in for a sound card with a process that saves what it is given.
    audio = createLocalAudio({bank,player:{name:'file',file:process.execPath,args:['-e','process.stdin.pipe(require("fs").createWriteStream('+JSON.stringify(file)+'))']}});
    const cue = audio.service.play('tone');
    assert.equal(cue.active,true);
    const size = () => statSync(file,{throwIfNoEntry:false})?.size ?? 0;
    await until(() => size() > 0);
    for (const end = performance.now()+250; performance.now() < end;);
    await until(() => !cue.active && size() >= 48000*.46*4);
    await audio.close();
    const b = readFileSync(file), x = Array.from({length:b.length>>2},(_,i) => b.readInt16LE(i*4)/32768), first = x.findIndex(v => Math.abs(v) > .01);
    let crossings = 0;
    for (let i = first; i < first+19200; i++) if (x[i-1] < 0 && x[i] >= 0) crossings++;
    assert.ok(Math.abs(crossings-200) <= 1,'an unbroken 500 Hz: '+crossings);
  } finally {
    await audio?.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
});

test('losing the player is silent to the app', async () => {
  const errors = [];
  const audio = createLocalAudio({bank,player:{name:'gone',file:'/nowhere/player'},onerror:e => errors.push(e.message)});
  try {
    audio.service.play('tone');
    await until(() => errors.length);
    assert.match(errors[0],/ENOENT/);
    assert.equal(audio.service.supported,false);
    assert.equal(audio.service.play('tone').active,false);
  } finally { await audio.close(); }
  assert.equal(errors.length,1);
});

test('system player search only accepts absolute PATH entries', () => {
  const dir = mkdtempSync(join(tmpdir(),'taf-player-')), previous = process.cwd();
  try {
    writeFileSync(join(dir,'aplay'),'',{mode:0o700});
    process.chdir(dir);
    assert.equal(findPlayer('linux',delimiter+'.'),null);
    assert.equal(findPlayer('linux',dir)?.file,join(dir,'aplay'));
  } finally { process.chdir(previous); rmSync(dir,{recursive:true,force:true}); }
});
