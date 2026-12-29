import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync,copyFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import {appDir,buildApps,compileApps} from './portable.mjs';
import {root,native,sources} from './targets.mjs';
import {pack} from './protocol.mjs';

const apps=buildApps(true);
const input=apps.map(id=>({name:id+'.jsx',source:readFileSync(new URL(id+'.jsx',appDir),'utf8')}));
const fixture={name:'practice.jsx',source:`export default function Practice() {
  let minutes=9998;
  return <layer title="Practice">
    <text y={1} align="start">{minutes}</text>
    <text y={3} align="end">{minutes > 9998 ? "At limit" : "Go"}</text>
    <button y={5} id="add" onActivate={()=> minutes = minutes + 1}>Add</button>
  </layer>;
}`};
const compile=source=>compileApps([{...fixture,source}]);
const generated=compileApps([...input,fixture]);
assert.deepEqual(compile(fixture.source),compile(fixture.source.replaceAll('\n','\r\n')));
for (const [from,to] of [
  ['9998','10000'],['9998','process.exit(1)'],['minutes + 1','false'],['minutes + 1','other + 1'],
  ['minutes + 1','minutes * 3'],['id="add"','id="add" bogus={true}'],
  ['<button','<button {...arbitrary}'],['<text y={3}','<text y={1}'],
  ['<text y={3}','<text y={15}'],['<text y={1}','<text w={2} y={1}'],
  ['return <layer','return <browser'],['let minutes','let minutes=0,minutes'],
  ['minutes = minutes + 1','fetch("https://example.org")'],
]) assert.throws(()=>compile(fixture.source.replace(from,to)),/practice\.jsx:\d+:\d+/);
assert.throws(()=>compileApps([fixture,fixture]),/Duplicate/);
assert.throws(()=>compileApps(Array(17).fill(fixture)),/1\.\.16/);

const dir=mkdtempSync(join(tmpdir(),'taf-e11-'));
const keys=['up','down','left','right','enter','escape','tab','backtab','b','home'];
try {
  // Compile an additional user app into the actual launcher without modifying the checkout.
  const win=process.platform==='win32',exe=join(dir,win?'shell.exe':'shell');
  copyFileSync(join(native,'taf_shell.c'),join(dir,'taf_shell.c'));
  writeFileSync(join(dir,'portable_apps.h'),generated.header);
  execFileSync(process.env.CC||(win?'gcc':'cc'),['-std=c11','-Wall','-Wextra','-Werror','-O2',
    '-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1','-I',native,
    ...sources.map(f=>join(f==='taf_shell.c'?dir:native,f)),join(root,'esp32s3/native/studio.c'),'-o',exe],{stdio:'inherit'});
  function run(keysIn) {
    const lines=execFileSync(exe,[],{encoding:'utf8',input:keysIn.map((key,i)=>(i+1)+' '+keys.indexOf(key)+'\n').join('')}).trim().split(/\r?\n/);
    assert.equal(lines.length,keysIn.length+1);
    return lines.map(line=>Buffer.from(line.split(' ').at(-1),'hex'));
  }
  const text=grid=>grid.filter((_,i)=>!(i%2)).toString('latin1');
  for (const [id,trace] of [
    ['checklist',['enter','down','enter','tab','enter','down','enter','down','enter','backtab','up','enter']],
    ['scorekeeper',['left','right','enter','down','enter','right','right','left','down','enter','tab','backtab']],
    ['practice',['enter','enter','tab','up']],
  ]) {
    const index=[...apps,'practice'].indexOf(id);
    assert.ok(index>=0);
    const js=generated.apps[index].desktop.replace("'@lowtolerance/taf'",JSON.stringify(import.meta.resolve('@lowtolerance/taf')));
    const view=(await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))).default;
    const open=['right','home',...Array(index+3).fill('down'),'enter'];
    const all=run([...open,...trace,'escape','enter','b','b']);
    const frames=all.slice(open.length,open.length+trace.length+1);
    for (const [i,grid] of frames.entries()) {
      const report=await captureApp(view,{cols:40,rows:15,mouse:false,steps:trace.slice(0,i).map(key=>({key}))});
      assertCleanCapture(report);
      assertAccessible(report);
      const screen=pack(report.frame);
      const diff=screen.findIndex((v,j)=>v!==grid[j]);
      assert.equal(diff,-1,id+' step '+i+' at '+diff+' desktop='+screen[diff]+' A2='+grid[diff]);
    }
    assert.match(text(all.at(-4)),/APPS/);
    assert.deepEqual(all.at(-3),frames[0],'fresh mount');
    assert.match(text(all.at(-2)),/TRUE BYPASS/);
    assert.match(text(all.at(-1)),/Boost +\/ +60%/);
    if (id==='checklist') assert.match(text(frames[7]),/Ready to play/);
    if (id==='scorekeeper') assert.match(text(frames[7]),/Away leads/);
    if (id==='practice') assert.match(text(frames[2]),/9999.*At limit/);
    console.log(id,frames.length,'matching TAF and native frames, reset and A2 bypass passed');
  }
} finally { rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
