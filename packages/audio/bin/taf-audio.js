#!/usr/bin/env node
import { closeSync, constants, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { createLocalAudio, defineBank, limits, renderWav } from '../src/index.js';
import { moduleOf } from '../src/tracker/player.js';
import { projectLimit } from '../src/tracker/project.js';

const usage = `taf-audio play <file> [--loop]        Play a .tracker.json, MOD, S3M, XM or WAV locally
taf-audio render <file> <new.wav> [--seconds N] [--rate HZ]
                                      Write a WAV file or a shorter excerpt
taf-audio info <file>                 Describe a module or song
taf-audio play <song> --instruments <GENMIDI or patch.003> [--voices 18]
                                      Play a MUS, MIDI or SCI0 song as an AdLib would
taf-audio say <string>                Play a BASIC PLAY string
Press Ctrl+C to stop.`;
const clean = s => String(s).slice(0,512).replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,' ').trimEnd();
const clock = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

// Bound reads on the open descriptor, even if a file grows while read.
// O_NONBLOCK lets us reject a pipe without waiting for a writer.
function readAsset(path, remaining = limits.bytes) {
  const project = /\.tracker\.json$/i.test(path);
  if (project) remaining = Math.min(remaining,projectLimit);
  let fd;
  try {
    fd = openSync(path,constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > remaining) throw Error();
    const bytes = Buffer.alloc(stat.size);
    for (let at = 0; at < bytes.length;) {
      const n = readSync(fd,bytes,at,bytes.length-at,null);
      if (!n) throw Error();
      at += n;
    }
    if (fstatSync(fd).size !== stat.size) throw Error();
    return bytes;
  } catch {
    if (project) throw Error('Expected a readable TAF-Tracker project up to '+projectLimit/1024+' KiB');
    throw Error('Expected readable, nonempty audio files up to '+limits.bytes/1048576+' MiB total');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

async function main() {
  const {positionals:[command,file,out,...rest],values} = parseArgs({allowPositionals:true,options:{
    help:{type:'boolean',short:'h'}, loop:{type:'boolean'}, instruments:{type:'string'},
    voices:{type:'string'}, seconds:{type:'string'}, rate:{type:'string'},
  }});
  const {help,loop = false,instruments,voices,rate,seconds} = values;
  if (help) return console.log(usage);
  if (rest.length || !file || !['play','render','info','say'].includes(command) || (command === 'render') !== Boolean(out) ||
      (command !== 'render' && (rate !== undefined || seconds !== undefined))) {
    console.log(usage);
    process.exitCode = command ? 1 : 0;
    return;
  }
  const data = command === 'say' ? null : readAsset(file);
  let sound;
  if (!data) sound = {synth:{play:file}};
  else if (instruments) sound = {fm:{song:data,instruments:readAsset(instruments,limits.bytes-data.length)},
    loop, voices:voices && Number(voices)};
  else sound = {[data.toString('latin1',0,4) === 'RIFF' ? 'sample' : 'module']:data,loop};
  const bank = defineBank({it:sound}), asset = bank.get('it');
  if (command === 'render') {
    const options = {};
    if (rate !== undefined) options.rate = Number(rate);
    if (seconds !== undefined) {
      options.seconds = Number(seconds);
      if (!(options.seconds > 0)) throw Error('Expected a positive duration in seconds');
    }
    const wav = renderWav(bank,'it',options);
    try { writeFileSync(out,wav,{flag:'wx'}); }
    catch (error) { throw Error(error.code === 'EEXIST' ? 'Output file already exists' : 'Could not write the WAV file'); }
    return console.log('Wrote '+clean(out)+'  '+clock(options.seconds ?? asset.seconds));
  }
  const track = bank.trackInfo('it');
  if (track) {
    console.log(clean(track.title || basename(file)));
    const count = (n,item)=>n+' '+item+(n===1?'':'s');
    console.log([track.format,count(track.channels,'channel'),count(track.patterns,'pattern'),clock(track.seconds)].join('  '));
    if (command === 'info' && asset.kind === 'module') for (const [i,x] of moduleOf(asset).instruments.entries())
      if (x && (x.name || x.samples.some(sample=>sample.length))) console.log(String(i).padStart(3),clean(x.name));
  }
  if (asset.kind === 'fm') console.log(clean(basename(file))+'  FM, '+(voices ?? 9)+' voices  '+clock(asset.seconds));
  if (!track && asset.kind === 'sample' && command === 'info') console.log(clean(basename(file))+'  WAV  '+clock(asset.seconds));
  if (command === 'info') return;
  let done;
  const ended = new Promise(resolve => { done = resolve; });
  const audio = createLocalAudio({bank,onerror(error) { console.error(clean(error.message)); process.exitCode = 1; done(); }});
  const cue = audio.service.play('it');
  process.once('SIGINT',done);
  const watch = setInterval(() => { if (!cue.active) done(); },50);
  await ended;
  clearInterval(watch);
  await audio.close();
}
main().catch(error => { console.error(clean(error.message)); process.exitCode = 1; });
