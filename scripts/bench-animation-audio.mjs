// Compare timeline deadlines to host requests and either preview sends or
// arrival of PCM in a stand-in player. No device, network or browser latency.
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// Unlike performance.now(), this clock has the same origin in both processes.
const now = () => Number(process.hrtime.bigint())/1e6;
const round = n => Math.round(n*1000)/1000;

function probe(file) {
  let tail = Buffer.alloc(0), frame = 0, last = -Infinity;
  process.stdin.on('data',chunk=>{
    const arrival = now();
    const data = tail.length ? Buffer.concat([tail,chunk]) : chunk;
    // Stereo 48 kHz, signed 16-bit. A hit begins above 1% of full scale
    // on the left channel after 50 ms or more below threshold.
    for (let i=0; i+3<data.length; i+=4,frame++) {
      if (Math.abs(data.readInt16LE(i)) <= 328) continue;
      if (frame-last > 2400) appendFileSync(file,arrival+'\n');
      last = frame;
    }
    tail = data.subarray(data.length-data.length%4);
  });
}

function stats(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b)=>a-b);
  const percentile = p => round(sorted[Math.ceil(p*sorted.length)-1]);
  return {count:sorted.length,p50:percentile(.5),p95:percentile(.95),max:percentile(1)};
}

async function run() {
  const { createView, createElement:h } = await import('../src/index.js');
  const { Screen } = await import('../src/term/screen.js');
  const { previewAudio:percussion } = await import('../src/dev/preview-audio.js');
  const { createLocalAudio, defineBank } = await import('../packages/audio/src/index.js');
  const { previewAudio } = await import('../packages/audio/src/preview.js');
  const bank = defineBank({hat:{synth:{wave:'noise',hold:.02,decay:.02}}});
  const fps = 20;
  // Give the native player time to start before measuring warm calls.
  // The uneven spacing relative to 50 ms frames exercises different phases.
  const markers = Array.from({length:32},(_,i)=>({name:'hit',atMs:i ? 1623+(i-1)*237 : 123}));
  const spec = {id:'drift',markers,tracks:[
    {target:'ship',property:'x',durationMs:markers.at(-1).atMs+300,from:0,to:50},
  ]};

  async function measure(kind, file) {
    const arrivals = [], requests = [], errors = [];
    let epoch, request;
    const screen = new Screen(80,25), tree = h('text',{id:'ship'},'[]');
    const view = createView({motion:{fps},now(){
      const time = now();
      epoch ??= time;
      return time;
    }});
    function send({messages}) {
      for (const message of messages) if (message.op === 'start') arrivals.push(now());
      queueMicrotask(()=>host.drain());
    }
    const host = kind === 'native-pcm'
      ? createLocalAudio({bank,onerror:error=>errors.push(error.message),player:{
        name:'probe',file:process.execPath,args:[fileURLToPath(import.meta.url),'--probe',file],
      }})
      : kind === 'engine-preview' ? previewAudio(send,{sounds:bank}) : percussion(send);
    try {
      host.configure?.({enabled:true,nonce:1});
      await wait(5);
      const audio = {play(...args) {
        const at = now();
        const voice = host.service.play(...args);
        if (voice.active) request = at;
        return voice;
      }};
      epoch = undefined;
      view.motion.play(spec,{audio,cues:[{name:'hit',asset:'hat'}],onCue({atMs}) {
        if (request !== undefined) requests.push({due:epoch+atMs,at:request});
        request = undefined;
      }});
      for (;;) {
        view.draw(screen,tree);
        const delay = view.nextUpdateIn();
        if (delay === undefined) break;
        await wait(delay);
      }
      const {audio:counts,skippedFrames,skippedMarkers} = view.motion.inspect()[0];
      if (host.close) {
        await host.close();
        const data = readFileSync(file,'utf8').trim();
        if (data) arrivals.push(...data.split('\n').map(Number));
      }
      // A stalled player can coalesce bursts or miss an onset. Avoid pairing
      // later detections to the wrong request when the totals disagree.
      const aligned = requests.length === arrivals.length && requests.length > 0;
      const observed = aligned ? arrivals.map((at,i)=>at-requests[i].due) : [];
      const adapter = aligned ? arrivals.map((at,i)=>at-requests[i].at) : [];
      console.log(JSON.stringify({node:process.version,platform:process.platform,kind,fps,
        markers:markers.length,skippedFrames,skippedMarkers,...counts,observed:arrivals.length,aligned,
        markerToRequestMs:stats(requests.map(r=>r.at-r.due)),markerToObservationMs:stats(observed),
        coldMarkerToObservationMs:aligned ? round(observed[0]) : null,
        coldRequestToObservationMs:aligned ? round(adapter[0]) : null,
        warmRequestToObservationMs:stats(adapter.slice(1)),errors}));
      if (!aligned || errors.length) process.exitCode = 1;
    } finally {
      view.dispose();
      if (host.close) await host.close();
      else host.dispose();
    }
  }

  const dir = mkdtempSync(join(tmpdir(),'taf-animation-audio-'));
  try {
    const file = join(dir,'onsets.txt');
    writeFileSync(file,'');
    for (const kind of ['native-pcm','engine-preview','percussion-preview']) await measure(kind,file);
  } finally { rmSync(dir,{recursive:true,force:true,maxRetries:3}); }
}

if (process.argv[2] === '--probe') probe(process.argv[3]);
else await run();
