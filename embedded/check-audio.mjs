// Headless signal, UI and streaming tests for the same C DSP as the firmware.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cwd=fileURLToPath(new URL('esp32s3/',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'taf-dsp-'));
const win=process.platform==='win32';
function compile(name,extra=[]) {
  const binary=join(dir,name+(win?'.exe':''));
  execFileSync(process.env.CC || (win?'gcc':'cc'),[
    '-std=c11','-O2','-Wall','-Wextra','-Werror','-Imain','main/taf_dsp.c',
    ...extra,'native/'+name+'.c','-lm','-o',binary,
  ],{cwd,stdio:'inherit'});
  return binary;
}

try {
  execFileSync(compile('dsp_test'),[],{stdio:'inherit',timeout:20000});
  const ui=compile('audio_ui',['-DCONFIG_TAF_I2S=1','main/taf_native.c','main/pedalboard.c']);
  execFileSync(ui,[],{stdio:'inherit',timeout:30000});

  const filter=compile('audio');
  const run=(input,...args)=>execFileSync(filter,args,{input,timeout:5000});
  // Include all PCM words, Windows text-mode control bytes and a short block.
  const dry=Buffer.alloc(65537*4);
  for (let i=0;i<65536;i++) {
    dry.writeUInt16LE(i,4*i);
    dry.writeUInt16LE(65535-i,4*i+2);
  }
  assert.deepEqual(run(dry,'0','0','0'),dry);
  const hit=Buffer.alloc(48000*4);
  hit.writeInt16LE(10000,0);
  const wet=run(hit);
  assert.deepEqual(wet,run(hit,'0','80','60'));
  assert.equal(wet.length,hit.length);
  assert.ok(!wet.equals(hit));
  const delayed=run(hit,'0','100','0');
  assert.equal(delayed.readInt16LE(4*14400),6000);
  assert.equal(delayed.readInt16LE(4*28800),2400);
  for (const [args,input] of [[[],Buffer.alloc(3)],[['21','0','0'],hit]]) {
    const result=spawnSync(filter,args,{input,timeout:5000});
    assert.equal(result.status,1);
    assert.equal(result.stdout.length,0);
  }
  console.log('Streaming PCM filter passed full-range bypass, delay, defaults and invalid input on '+process.platform+'.');
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:5});
}
