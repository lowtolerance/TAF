import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,truncateSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {defineBank,limits,render,renderWav} from '../src/index.js';
import {decodeWav} from '../src/sample.js';
import {writeXm} from './fixtures/write.js';

const pulse = writeXm({
  title:'Test\x1b[2J',orders:[0],patterns:[ [[],[{n:49,i:1}]] ],
  instruments:[{name:'Pulse',data:Float32Array.from([0,1,-1,.5,-.5,0])}],
});
const bank = defineBank({pulse:{module:pulse}});

test('offline render bounds output and validates event timing and controls before mixing', () => {
  for (const rate of [0,7999,8000.5,192001,NaN,Infinity])
    assert.throws(()=>render(bank,'pulse',{rate}),/rate/);
  for (const options of [{seconds:NaN},{seconds:-1},{tail:Infinity},{tail:-1}])
    assert.throws(()=>render(bank,'pulse',options),/duration/);
  assert.throws(()=>render(bank,'pulse',{seconds:(limits.frames+1)/48000}),/frames/);
  assert.throws(()=>render(bank,[{at:Number.MAX_VALUE,play:'pulse'}]),/frames/);
  assert.throws(()=>render(bank,Array(limits.events+1)),/events/);
  assert.throws(()=>render(bank,'missing'),/Unknown render asset/);
  for (const fields of [{at:NaN},{at:-1},{speed:Infinity},{speed:0},{gain:-1},{pan:1.1},{channel:'missing'}])
    assert.throws(()=>render(bank,[{at:0,play:'pulse',...fields}]),/time|channel/);
});

test('an empty schedule or events beyond the excerpt produce silent stereo WAV output', () => {
  for (const events of [[],[{at:.125,play:'pulse'}],[{at:2000,play:'pulse'}],[{at:0,play:'pulse',gain:0}]]) {
    const {data,rate} = decodeWav(renderWav(bank,events,{rate:8000,seconds:.125}));
    assert.equal(rate,8000);
    assert.equal(data.length,2);
    for (const channel of data) {
      assert.equal(channel.length,1000);
      assert.ok(channel.every(sample=>sample===0));
    }
  }
  const excerpt = render(bank,'pulse',{rate:8000,seconds:.125});
  assert.ok(excerpt.left.some(sample=>sample!==0));
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(),'taf-render-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  const path = name=>join(cwd,name);
  const cli = fileURLToPath(new URL('../bin/taf-audio.js',import.meta.url));
  const run = (expected,...args)=>{
    const {error,status,stdout,stderr} = spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:20000});
    assert.ifError(error);
    assert.equal(status,expected,stderr);
    assert.doesNotMatch(stdout+stderr,/[\x1b\x7f-\x9f\u202e]/);
    return expected ? stderr : stdout;
  };
  return {path,run};
}

test('audio CLI inspects a tracker, renders the pulse and preserves an existing file', t=>{
  const {path,run} = fixture(t);
  writeFileSync(path('pulse.xm'),pulse);
  assert.match(run(0,'info','pulse.xm'),/Test \[2J\r?\nXM  4 channels  1 pattern[\s\S]*Pulse/);
  assert.match(run(0,'render','pulse.xm','out.wav'),/Wrote out.wav/);
  const bytes = readFileSync(path('out.wav'));
  assert.deepEqual(bytes,Buffer.from(renderWav(bank,'pulse')));
  assert.ok(decodeWav(bytes).data[0].some(x=>x!==0));
  run(0,'render','pulse.xm','excerpt.wav','--seconds','0.125','--rate','8000');
  const excerpt = decodeWav(readFileSync(path('excerpt.wav')));
  assert.equal(excerpt.rate,8000);
  assert.equal(excerpt.data[0].length,1000);
  writeFileSync(path('out.wav'),'keep');
  assert.match(run(1,'render','pulse.xm','out.wav'),/already exists/);
  assert.equal(readFileSync(path('out.wav'),'utf8'),'keep');
});

test('audio CLI rejects oversized files, excessive combined inputs and non-files', t=>{
  const {path,run} = fixture(t);
  writeFileSync(path('large'),pulse);
  truncateSync(path('large'),limits.bytes+1);
  assert.match(run(1,'info','large'),/32 MiB/);
  writeFileSync(path('short'),pulse);
  truncateSync(path('large'),limits.bytes);
  assert.match(run(1,'info','short','--instruments','large'),/32 MiB/);
  assert.match(run(1,'info','.'),/readable/);
  assert.doesNotMatch(run(1,'info','missing\x1b[2J\u202e'),/missing/);
});
