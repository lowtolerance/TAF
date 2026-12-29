// Run real host packets through the same parser compiled into the board.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureApp} from '@lowtolerance/taf/testing';
import demo from '../examples/panel/app.js';
import {pack,panel,packet,encodeGrid,ACK,KEY,RESYNC,DELTA,FULL} from './protocol.mjs';

const cwd=fileURLToPath(new URL('esp32s3/',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'taf-panel-'));
const win=process.platform==='win32';
const cc=process.env.CC || (win?'gcc':'cc');
function compile(name,sources=['main/taf_client.c']) {
  const binary=join(dir,name+(win?'.exe':''));
  execFileSync(cc,['-std=c11','-O2','-Wall','-Wextra','-Werror','-Imain',
    ...sources,'native/'+name+'.c','-o',binary],{cwd,stdio:'inherit'});
  return binary;
}
try {
  execFileSync(compile('runtime',['main/taf_native.c','main/pedalboard.c']),[],{stdio:'inherit'});
  execFileSync(compile('core_test',['-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1',
    'main/taf_native.c','main/taf_core.c','main/pedalboard.c','main/pedal_app.c',
    'main/taf_presets.c','main/taf_shell.c']),[],{cwd:dir,stdio:'inherit'});
  execFileSync(compile('update_test',[]),[],{stdio:'inherit'});
  execFileSync(compile('selftest'),[],{stdio:'inherit'});
  const binary=compile('harness');
  const before=await captureApp(demo,{cols:panel.cols,rows:panel.rows});
  const after=await captureApp(demo,{cols:panel.cols,rows:panel.rows,steps:[{key:'enter'}]});
  let grid=pack(before.frame), next=pack(after.frame);
  const full=encodeGrid(grid,null,65535), change=encodeGrid(next,grid,0);
  assert.equal(full[3],FULL);
  assert.equal(change[3],DELTA);
  const run=(input,args=[])=>execFileSync(binary,args,{input:Buffer.concat(input)});
  assert.deepEqual(run([full,change],['4']),Buffer.concat([
    packet(ACK,65535),packet(ACK,0),packet(KEY,0,Buffer.of(4)),next]));
  const gap=encodeGrid(next,grid,2);
  assert.deepEqual(run([full,gap]),Buffer.concat([packet(ACK,65535),packet(RESYNC,65535),grid]));
  const damaged=Buffer.from(change);
  damaged[10]^=1;
  assert.deepEqual(run([full,damaged,encodeGrid(next,null,1)]),Buffer.concat([
    packet(ACK,65535),packet(RESYNC,65535),packet(ACK,1),next]));
  // Vary the density of the damage and check every acknowledgement including
  // dense updates large enough to switch the encoder back to a full frame.
  const stream=[full], expected=[packet(ACK,65535)];
  let random=42;
  const roll=()=>random=(Math.imul(1664525,random)+1013904223)>>>0;
  for (let i=0;i<128;i++) {
    next=Buffer.from(grid);
    for (let j=0;j<1<<(i%11);j++) next[roll()%next.length]^=1+(roll()%255);
    next[0]=i;
    const p=encodeGrid(next,grid,i);
    assert.ok(p.length<=1210);
    stream.push(p);
    expected.push(packet(ACK,i));
    grid=next;
  }
  assert.deepEqual(run(stream),Buffer.concat([...expected,grid]));
  console.log('Host/C compatibility passed on '+process.platform+
    '. Control Panel full '+full.length+' B, toggle '+change.length+' B, including headers.');
} finally {
  rmSync(dir,{recursive:true,force:true});
}
