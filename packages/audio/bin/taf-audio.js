#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { createLocalAudio, defineBank, renderWav } from '../src/index.js';
import { moduleOf } from '../src/tracker/player.js';

const usage = `taf-audio play <file> [--loop]        Play a MOD, S3M, XM or WAV on this machine
taf-audio render <file> <new.wav>     Write it to a WAV file
taf-audio info <file>                 Describe a module or song
taf-audio play <song> --instruments <GENMIDI or patch.003> [--voices 18]
                                      Play a MUS, MIDI or SCI0 song as an AdLib would
taf-audio say "T140 L8 CEG>C"         Play a PLAY string, as BASIC would
Press Ctrl+C to stop.`;
const clean = s => s.replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trimEnd();
const clock = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

async function main() {
  const {positionals:[command,file,out],values:{loop = false,instruments,voices}} = parseArgs({allowPositionals:true,options:{loop:{type:'boolean'},instruments:{type:'string'},voices:{type:'string'}}});
  if (!file || !['play','render','info','say'].includes(command) || (command === 'render') !== Boolean(out)) { console.log(usage); process.exitCode = command ? 1 : 0; return; }
  const data = command === 'say' ? null : readFileSync(file);
  const bank = defineBank({it:instruments && data ? {fm:{song:data,instruments:readFileSync(instruments)},loop,voices:voices && Number(voices)} : data ? {[data.toString('latin1',0,4) === 'RIFF' ? 'sample' : 'module']:data,loop} : {synth:{play:file}}}), asset = bank.get('it');
  if (command === 'render') { writeFileSync(out,renderWav(bank,'it'),{flag:'wx'}); return console.log('Wrote '+out+'  '+clock(asset.seconds)); }
  if (asset.kind === 'module') {
    const m = moduleOf(asset);
    console.log(clean(m.title) || basename(file),'\n'+m.format+'  '+m.channels+' channels  '+m.patterns.length+' patterns  '+clock(asset.seconds));
    if (command === 'info') for (const [i,x] of m.instruments.entries()) if (x && (x.name || x.samples.length)) console.log(String(i).padStart(3),clean(x.name));
  }
  if (asset.kind === 'fm') console.log(basename(file)+'  FM, '+(voices ?? 9)+' voices  '+clock(asset.seconds));
  if (command === 'info') return;
  let done;
  const ended = new Promise(resolve => { done = resolve; });
  const audio = createLocalAudio({bank,onerror(error) { console.error(error.message); process.exitCode = 1; done(); }});
  const cue = audio.service.play('it');
  process.once('SIGINT',done);
  const watch = setInterval(() => { if (!cue.active) done(); },50);
  await ended;
  clearInterval(watch);
  await audio.close();
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
