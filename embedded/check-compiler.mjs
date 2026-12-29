// Exercise both compiler backends in isolation. No serial port or device.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureApp} from '@lowtolerance/taf/testing';
import {buildPanel,compilePanel,panelSource} from './compiler.mjs';
import {native,root} from './targets.mjs';
import {pack} from './protocol.mjs';

buildPanel(true);
const source=readFileSync(panelSource,'utf8').replaceAll('\r\n','\n');
assert.deepEqual(compilePanel(source),compilePanel(source.replaceAll('\n','\r\n')));
for (const broken of [
  source.replace('level={2}','level={6}'),
  source.replace('level={2}','level={process.exit(1)}'),
  source.replace('row={6}','row={4}'),
  source.replace('slot="echo"','slot="reverb"'),
  source.replace('label="Echo"','label="Boost"'),
  source.replace('label="Echo"','label="Oversize"'),
  source.replace('color={224}','color={224} unknown={3}'),
  source.replace('right="increase"','right="decrease"'),
  source.replace('bypass="bypass"','bypass="reset"'),
  source.replace('<Help','<Opaque'),
  source.replace('<Heading','<Heading {...props}'),
  source+'\nconsole.log(1);',
]) assert.throws(()=>compilePanel(broken),/app\.jsx:\d+:\d+/);

const keys=['up','down','left','right','enter','escape','tab','backtab','b'];
async function compare(input,trace,variant) {
  const dir=mkdtempSync(join(tmpdir(),'taf-e10-'));
  try {
    const output=compilePanel(input);
    // Resolve the actual package before loading the temporary ESM output.
    const js=output.desktop.replace("'@lowtolerance/taf'",JSON.stringify(import.meta.resolve('@lowtolerance/taf')));
    const app=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
    const board=join(dir,'pedalboard.c');
    copyFileSync(join(native,'pedalboard.c'),board);
    writeFileSync(join(dir,'pedal_program.h'),output.native);
    const win=process.platform==='win32',exe=join(dir,win?'panel.exe':'panel');
    execFileSync(process.env.CC||(win?'gcc':'cc'),['-std=c11','-Wall','-Wextra','-Werror','-O2',
      '-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1','-I',native,board,
      ...['taf_native','taf_core','taf_presets','taf_shell','pedal_app'].map(f=>join(native,f+'.c')),
      join(root,'esp32s3/native/studio.c'),'-o',exe],{stdio:'inherit'});
    const frames=execFileSync(exe,[],{encoding:'utf8',
      input:trace.map((k,i)=>(i+1)+' '+keys.indexOf(k)+'\n').join('')}).trim().split(/\r?\n/);
    assert.equal(frames.length,trace.length+1);
    const snapshots=[];
    for (const [i,line] of frames.entries()) {
      const steps=trace.slice(0,i).map(key=>({key}));
      const physical=Buffer.from(line.split(' ').at(-1),'hex');
      assert.equal(physical.length,1200);
      const desktop=await captureApp(app.desktop,{cols:40,rows:15,mouse:false,steps});
      const mirror=await captureApp(app.a2Preview,{cols:40,rows:15,mouse:false,steps});
      const rendered=pack(mirror.frame);
      const actual=pack(desktop.frame);
      for (let j=0;j<1200;j++) {
        const tag=variant+' step '+i+' ('+trace[i-1]+'), byte '+j;
        assert.equal(rendered[j],physical[j],tag+' A2 mirror');
        if (j<160 || j>=240) assert.equal(actual[j],physical[j],tag+' desktop');
      }
      snapshots.push(desktop.text);
    }
    console.log(variant,frames.length,'matching desktop and A2 frames, including attributes');
    return snapshots;
  } finally {rmSync(dir,{recursive:true,force:true,maxRetries:5});}
}
const normal=await compare(source,['left','left','left','right','enter','down','right','right',
  'tab','enter','backtab','up','b','right','tab','b','escape','down','enter','up','escape',
  'escape','enter','down','escape','b','right'],'Pedalboard');
assert.match(normal[0],/Boost +\/ +40%/);
const changed=source.replace('label="Boost" row={4} level={2}','label="Gain" row={3} level={3}')
  .replace('left="decrease" right="increase"','left="increase" right="decrease"')
  .replace('color={224}','color={31}');
const edited=await compare(changed,['right','enter','escape','escape'],'Edited JSX');
assert.match(edited[0].split('\n')[3],/Gain/);
assert.match(edited[0],/Gain +\/ +60%/);
assert.match(edited[1],/Gain +\/ +40%/);
assert.equal(edited[4],edited[0]);
