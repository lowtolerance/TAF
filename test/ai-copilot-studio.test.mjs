import assert from 'node:assert/strict';
import test from 'node:test';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {hostedStudio} from '../examples/studio/app.js';

const typo="import { Buton, useState } from '@lowtolerance/taf';";
const valid=typo.replace('Buton','Button');

function fixture(text,overrides={}) {
  const calls=[];
  const record=name=>()=>{calls.push(name);throw Error('Unexpected '+name);};
  const app=hostedStudio({
    name:'Dock',mode:'Hosted',files:['app.jsx'],read:()=>({text,revision:1}),
    build:record('build'),test:record('test'),qualify:record('qualify'),
    submit:record('submit'),capture:record('capture'),...overrides
  });
  return {app,calls};
}

async function view(app,keys,options={}) {
  const capture=await captureApp(app,{profile:'ansi',cols:40,rows:14,...options,
    steps:keys.map(key=>typeof key==='string'?{key}:key)});
  assertCleanCapture(capture);
  assertAccessible(capture);
  return capture;
}

for (const profile of ['ansi','web']) test('Studio '+profile+' F4 reviews the selected file without running tools',async()=>{
  const {app,calls}=fixture(typo+'\nthrow Error("never evaluate this")');
  const result=await view(app,['f4','b','k','t','s','f2'],{profile});
  assert.match(result.text,/COPILOT +\/ +Offline/);
  assert.match(result.text,/Review only/);
  assert.match(result.text,/Line 1 .*Button/);
  assert.match(result.text,/- import \{ Buton/);
  assert.match(result.text,/\+ import \{ Button/);
  assert.doesNotMatch(result.text,/never evaluate/);
  if (profile==='ansi') {
    const wire=decodeCP437(Buffer.from(result.wireBase64,'base64'));
    assert.match(wire,/COPILOT/);
    assert.doesNotMatch(wire,/\x1b\[[0-9;]*(?:38|48);[25];/);
  }
  assert.match((await view(app,['enter','f4','escape'],{profile})).text,/Read only/);
  assert.deepEqual(calls,[]);
});

test('Studio reviews an unsaved change and returns with focus and undo intact',async()=>{
  const saves=[];
  const {app,calls}=fixture(valid,{save:(name,next)=>saves.push(next)});
  const draft=['enter',...Array(valid.indexOf('tt')).fill('right'),'delete','f4'];
  assert.match((await view(app,draft)).text,/\+ import \{ Button/);
  const back=[...draft,'f2','escape'];
  const edit=await view(app,back);
  assert.match(edit.text,/\* app.jsx/);
  assert.match(edit.text,/import \{ Buton,/);
  assert.equal(edit.semantics.find(item=>item.focused).role,'editor');
  const undo=await view(app,[...back,'ctrl-z']);
  assert.match(undo.text,/import \{ Button,/);
  assert.doesNotMatch(undo.text,/\* app.jsx/);
  assert.deepEqual(saves,[]);
  assert.deepEqual(calls,[]);
});

test('Studio Copilot wraps and pages the same suggestions after a narrow resize',async()=>{
  const {app}=fixture(typo.replace('useState','useStat, Laye, Panle'));
  const start=['enter','f4',{resize:[40,10]}];
  const first=await view(app,start);
  assert.match(first.text,/Line 1 .*Button/);
  assert.doesNotMatch(first.text,/Panel/);
  const next=await view(app,[...start,'pagedown']);
  assert.notEqual(next.text,first.text);
  assert.equal((await view(app,[...start,'pagedown','pageup'])).text,first.text);
  assert.match((await view(app,[...start,'end',{resize:[80,25]}])).text,/Panel/);
});

test('Studio includes a compiler jump code and forgets it after the draft changes',async()=>{
  const {app}=fixture(valid,{save:assert.fail,async build(){
    throw Object.assign(Error('Cannot build'),{code:'TAF_COMPILE',diagnostics:[
      {file:'app.jsx',code:'TS2322',line:1,column:1,message:'Private diagnostic text'}
    ]});
  }});
  const jump=['b','tab','enter','enter','f4'];
  const result=await view(app,jump);
  assert.match(result.text,/TAF_COMPILE/);
  assert.doesNotMatch(result.text,/Private diagnostic text/);
  const after=await view(app,[...jump,'escape','x','f4']);
  assert.match(after.text,/COPILOT/);
  assert.doesNotMatch(after.text,/TAF_COMPILE/);
});
