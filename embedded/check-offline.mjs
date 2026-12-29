// Compile exactly the offline UI sources. The process gets only button IDs,
// no frame data, serial client, Node callback, network or external resources.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureApp} from '@lowtolerance/taf/testing';
import demo from '../examples/panel/app.js';
import {pack,panel} from './protocol.mjs';

const {cols,rows}=panel;
const cells=cols*rows;
const recordBytes=4+2*cells;
const names=['up','down','left','right','enter','escape','tab','backtab'];
const taps=[
  'enter','left','left','left','right','right','right','right','right','right',
  'tab','enter','left','enter','backtab','up','right','enter','down',
  'tab','tab','tab','backtab','backtab','backtab','unknown',
  'escape','down','right','enter','escape','escape','down','right','enter',
];
const input=Buffer.from(taps.map(key=>{
  if (key==='unknown') return 255;
  assert.ok(names.includes(key),key);
  return names.indexOf(key);
}));

// Compare CP437 glyphs and attributes, including background-only changes.
function compare(actual,expected,label) {
  for (let i=0;i<cells;i++) {
    const a=actual.readUInt16LE(2*i), b=expected.readUInt16LE(2*i);
    if (a!==b) assert.fail(label+' at ('+i%cols+','+Math.floor(i/cols)+
      ') expected 0x'+b.toString(16)+' but LCD received 0x'+a.toString(16));
  }
}

// Count changed cells independently of the runtime. A contiguous span
// cannot cross a row boundary, even on a full repaint.
function damage(actual,previous) {
  let painted=0,spans=0,inSpan=false;
  for (let i=0;i<cells;i++) {
    const changed=!previous || previous.readUInt16LE(2*i)!==actual.readUInt16LE(2*i);
    if (changed) {
      painted++;
      if (!inSpan || i%cols===0) spans++;
    }
    inSpan=changed;
  }
  return {painted,spans};
}

async function check(binary) {
  const output=execFileSync(binary,[],{input,timeout:10000});
  assert.equal(output.length,(taps.length+1)*recordBytes);
  let paused=false,previous,steps=[],matches=0,quiet=0,maxPainted=0;
  for (let i=0;i<=taps.length;i++) {
    const tap=taps[i-1],label='step '+i+' ('+(tap??'boot')+')';
    const offset=i*recordBytes;
    const painted=output.readUInt16LE(offset),spans=output.readUInt16LE(offset+2);
    const actual=output.subarray(offset+4,offset+recordBytes);
    // Back is an offline-only menu. Select resumes the same JS reference
    // session and a second Back starts from the demo's initial state.
    const menuTransition=paused || tap==='escape';
    if (paused) {
      if (tap==='escape') steps=[];
      paused=tap!=='enter' && tap!=='escape';
    } else if (tap==='escape') paused=true;
    else if (tap && tap!=='unknown') steps.push({key:tap});

    if (paused) {
      const text=actual.filter((_,i)=>i%2===0).toString('latin1');
      assert.match(text,/PEDALBOARD PAUSED/,label);
      assert.match(text,/Select to resume/,label);
      assert.match(text,/Back again resets all pedals/,label);
    } else {
      const report=await captureApp(demo,{cols,rows,mouse:false,steps});
      compare(actual,pack(report.frame),label);
      matches++;
    }
    assert.deepEqual({painted,spans},damage(actual,previous),label+' LCD spans');
    if (!i) assert.equal(painted,cells,'cold start repaints all cells');
    else if (actual.equals(previous)) {
      assert.equal(painted,0,label+' repeated an unchanged frame');
      quiet++;
    } else if (!menuTransition) {
      // Selection can update two whole pedal rows and one numeric label.
      assert.ok(spans>0 && painted<=3*cols,label+' repainted '+painted+' cells');
      maxPainted=Math.max(maxPainted,painted);
    }
    previous=actual;
  }
  assert.equal(quiet,5,'level limits, unknown key and paused navigation should be silent');
  console.log('Standalone pedalboard on '+process.platform+': '+matches+
    ' matching JS frames, '+quiet+' silent inputs, pause/resume/reset passed. '+
    'Peak ordinary update '+maxPainted+'/'+cells+' cells.');
}

function desktop(binary) {
  const text=execFileSync(binary,[],{input:'sdebeq\n',encoding:'utf8',timeout:10000});
  const lines=text.split(/\r?\n/).filter(line=>/^[>|]/.test(line));
  assert.equal(lines.length,6*rows,'desktop boot and five actions before Quit');
  const frame=i=>lines.slice(i*rows,(i+1)*rows).join('\n');
  assert.match(frame(0),/^> +\[ Boost +OFF/m);
  assert.match(frame(1),/^> +\[ Echo +ON +####\./m);
  assert.match(frame(2),/^> +\[ Echo +ON +##### /m);
  assert.match(frame(3),/^> +\[ Echo +OFF +\.{5} /m);
  assert.match(frame(3),/Echo +\/ +100%/);
  assert.match(frame(4),/PEDALBOARD PAUSED/);
  assert.equal(frame(5),frame(3),'resume restores the exact visible selection and level');
  console.log('Desktop pedalboard passed Echo 100% OFF, pause, resume and quit.');
}

const cwd=fileURLToPath(new URL('esp32s3/',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'taf-offline-'));
const win=process.platform==='win32';
function compile(name) {
  const binary=join(dir,name+(win?'.exe':''));
  execFileSync(process.env.CC || (win?'gcc':'cc'),
    ['-std=c11','-O2','-Wall','-Wextra','-Werror','-Imain',
      'main/taf_native.c','main/pedalboard.c','native/'+name+'.c','-o',binary],
    {cwd,stdio:'inherit'});
  return binary;
}
try {
  await check(compile('offline'));
  desktop(compile('demo'));
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:5});
}
