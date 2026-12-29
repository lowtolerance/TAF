import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {openPreviewSession} from '@lowtolerance/taf/dev';
import {deviceProfiles} from '@lowtolerance/taf/embedded';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import studio,{projectStudio} from '../examples/studio/app.js';

async function start(t) {
  const events=new EventEmitter();
  let frame, text;
  const session=await openPreviewSession({entry:'examples/studio/app.js',cols:100,rows:35,
    onFrame(snapshot) {
      frame=snapshot.frame;
      text=frame.ch.join('');
      events.emit('frame');
    }});
  t.after(()=>session.close());
  return {
    key(key) {
      assert.ok(session.key(key.length===1?{name:'char',ch:key}:{name:key}));
    },
    resize(cols,rows) { assert.ok(session.resize(cols,rows)); },
    click(label) {
      const i=text.indexOf(label);
      assert.ok(i>=0,label);
      assert.ok(session.click(i%frame.cols,Math.floor(i/frame.cols),frame.pointerRevision));
    },
    async see(pattern) {
      const signal=AbortSignal.timeout(20000);
      while (!pattern.test(text)) {
        try { await once(events,'frame',{signal}); }
        catch { assert.match(text,pattern); }
      }
      return text;
    },
  };
}

test('Studio projects real device inputs, limits and fresh apps in all seven profiles',async t=>{
  const {key,click,see,resize}=await start(t);
  click('X  Device demo');
  await see(/PEDALBOARD/);
  assert.match(await see(/Grid ~1200 B/),/320x240 px +\/ +40x15/);
  key('+');
  await see(/Echo +\/ +80%/);
  key('enter');
  await see(/Echo +OFF/);
  click('Right');
  await see(/Echo +\/ +100%/);
  key('-');
  await see(/Boost +\/ +40%/);
  key('tab');
  await see(/Echo +\/ +100%/);
  key('backtab');
  await see(/Boost +\/ +40%/);
  key('r');
  await see(/Echo +ON/);
  for (const [i,p] of deviceProfiles.entries()) {
    if (i>0) key(']');
    const label=p.width+'x'+p.height;
    const text=await see(new RegExp(label));
    assert.ok(text.includes(p.cols+'x'+p.rows));
    assert.ok(text.includes(p.display.maxFPS+' fps'));
    assert.ok(text.includes('PEDALBOARD'));
    if (p.id==='lcd') {
      assert.match(text,/16x2/);
      assert.match(text,/Boost +OFF/);
      key('down');
      await see(/Echo +ON/);
    }
    if (p.mono) {
      assert.match(text,/Reduced motion/);
      assert.doesNotMatch(text,/Dial/);
      key('+');
      await see(/No cw control/);
    }
  }
  key(']');
  await see(/Grid ~1200 B/);
  click('3 Square TFT');
  await see(/240x240/);
  resize(40,14);
  await see(/HJKL pan/);
  key('j');
  await see(/^(?!.*PEDALBOARD).*Reverb +ON/);
  click('Reverb');
  await see(/Reverb +OFF/);
  key('backspace');
  await see(/App exited/);
  key('escape');
  await see(/D devices/);
  key('d');
  await see(/LIGHT TABLE/);
  key('f8');
  await see(/D devices/);
});

test('Studio device panel is operable at 40x12 on a keyboard-only ANSI terminal',async()=>{
  const result=await captureApp(studio,{cols:40,rows:12,profile:'ansi',mouse:false,reducedMotion:true,
    steps:[{key:'x'},{key:'2'}],timeoutMs:30000});
  assertAccessible(result);
  assertCleanCapture(result);
  assert.match(result.text,/128x64 +21x8 +Mono/);
  assert.match(result.text,/PEDALBOARD/);
  assert.match(result.text,/\[ OK \]/);
});

test('D respects project execution grants and supplies device capabilities to a trusted app',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf device '));
  t.after(()=>rmSync(directory,{force:true,recursive:true,maxRetries:5}));
  mkdirSync(join(directory,'src'));
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,'src/app.js'),`
    import {writeFileSync} from 'node:fs';
    export default async ui=>{
      writeFileSync(new URL('../executed',import.meta.url),'yes');
      const caps=ui.capabilities;
      ui.screen.put(0,0,[ui.cols,ui.rows,caps.encoding,caps.color,caps.pointer,caps.maxFPS].join('/'));
      ui.flush();
      await ui.key();
    }`);
  const options={steps:[{key:'d'}],timeoutMs:30000};
  const denied=await captureApp(projectStudio({directory}),options);
  assert.match(denied.text,/--trust-project/);
  assert.equal(existsSync(join(directory,'executed')),false);
  const allowed=await captureApp(projectStudio({directory,trust:true}),options);
  assert.match(allowed.text,/40\/15\/cp437\/16\/false\/20/);
  assert.equal(existsSync(join(directory,'executed')),true);
  assertCleanCapture(allowed);
});
