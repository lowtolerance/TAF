import { parentPort as port, workerData } from 'node:worker_threads';
import { Mixer } from './mixer.js';
import { toPcm16 } from './sample.js';
import { findPlayer, openPlayer } from './speaker.js';

const rate = 48000, lead = workerData.latencyMs/1000, size = 480;
const mixer = new Mixer(workerData.assets,rate), left = new Float32Array(size), right = new Float32Array(size);
const command = workerData.player ?? findPlayer();
let child, began = 0, written = 0, idle = 0, closed = false;

function open() {
  if (!command) return finish('No audio player found. Install PipeWire, PulseAudio, ALSA, SoX or FFmpeg');
  const mine = child = openPlayer(command,rate);
  const gone = error => {
    if (child !== mine) return;
    child = undefined;
    finish(error?.message ?? command.name+' stopped');
  };
  mine.once('error',gone);
  mine.once('exit',() => gone());
  mine.stdin.on('error',gone);
  began = performance.now()/1000; written = 0;
}
function shut() {
  const old = child;
  child = undefined;
  if (!old) return;
  old.stdin.end();
  const timeout = setTimeout(() => old.kill(),300);
  old.once('exit',() => clearTimeout(timeout));
}

const timer = setInterval(() => {
  if (!mixer.voices.size) {
    if (child && (idle += .01) > 4) shut();     // free the device between sounds
    if (!child) return;
  } else { idle = 0; if (!child) open(); }
  if (!child) return;
  const now = performance.now()/1000-began;
  if (now-written/rate > .5) written = Math.floor(now*rate); // the machine slept
  while (written/rate < now+lead && child.stdin.writableLength < rate*4*.5) {
    mixer.render(left,right,size);
    const bytes = Buffer.allocUnsafe(size*4);
    toPcm16(left,right,bytes);
    child.stdin.write(bytes);
    written += size;
  }
},10);
function finish(message) {
  closed = true;
  clearInterval(timer);
  shut();
  if (message) port.postMessage({op:'lost',message});
  port.close();
}

port.on('message',m => {
  if (closed) return;
  if (m.op === 'close') return finish();
  if (m.op === 'start') {
    const remaining = m.due === undefined ? 0 : m.due-performance.now();
    if (remaining >= -(m.options.maxLateMs ?? Infinity))
      mixer.start(m.voice,m.asset,{...m.options,delayMs:Math.max(0,remaining)});
  }
  else if (m.op === 'open') mixer.open(m.voice,m.options);
  else if (m.op === 'push') mixer.push(m.voice,m.samples,m.rate);
  else if (m.op === 'adjust') mixer.adjust(m.voice,m.change);
  else if (m.op === 'level') mixer.setLevel(m.voice,m.level);
  else if (m.op === 'clear') mixer.clear();
  else if (m.op === 'stop' && m.immediate) mixer.voices.delete(m.voice);
  else mixer[m.op](m.voice);
  port.postMessage({op:'drain'});
});
