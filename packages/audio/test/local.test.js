import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLocalAudio, defineBank } from '../src/index.js';
import { findPlayer } from '../src/speaker.js';

const bank = defineBank({tone:{synth:{wave:'sine',freq:500,hold:.4,decay:.05}}});
const wait = ms => new Promise(done => setTimeout(done,ms));

test('the mixer keeps real time while the app is busy', async () => {
  const dir = mkdtempSync(join(tmpdir(),'taf-audio-')), file = join(dir,'out.raw');
  try {
    // Stand in for a sound card with a process that saves what it is given.
    const audio = createLocalAudio({bank,player:{name:'file',file:process.execPath,args:['-e','process.stdin.pipe(require("fs").createWriteStream('+JSON.stringify(file)+'))']}});
    const cue = audio.service.play('tone');
    assert.equal(cue.active,true);
    await wait(250);
    for (const end = performance.now()+250; performance.now() < end;);
    await wait(200);
    assert.equal(cue.active,false);
    await audio.close();
    const b = readFileSync(file), x = Array.from({length:b.length>>2},(_,i) => b.readInt16LE(i*4)/32768), first = x.findIndex(v => Math.abs(v) > .01);
    let crossings = 0;
    for (let i = first; i < first+19200; i++) if (x[i-1] < 0 && x[i] >= 0) crossings++;
    assert.ok(Math.abs(crossings-200) <= 1,'an unbroken 500 Hz: '+crossings);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('losing the player is silent to the app', async () => {
  let message;
  const audio = createLocalAudio({bank,player:{name:'gone',file:'/nowhere/player'},onerror:e => { message = e.message; }});
  audio.service.play('tone');
  await wait(300);
  assert.match(message,/ENOENT/);
  assert.equal(audio.service.supported,false);
  assert.equal(audio.service.play('tone').active,false);
  await audio.close();
  assert.equal(findPlayer('linux','/nowhere'),null);
});
