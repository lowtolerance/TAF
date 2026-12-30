import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVoice} from '@lowtolerance/taf/ai/voice';
import {browserVoice} from '@lowtolerance/taf/ai/voice-browser';

// Browser event fixtures only. No device, language pack or network required.
function fixture(t) {
  const old = Object.getOwnPropertyDescriptor(globalThis,'window');
  const page = new EventTarget();
  Object.defineProperty(globalThis,'window',{value:page,configurable:true});
  t.after(() => {
    if (old) Object.defineProperty(globalThis,'window',old);
    else delete globalThis.window;
  });
  page.document = new EventTarget();
  page.navigator = {userActivation:{isActive:true}};
  const mics = [], lines = [], voices = [];
  page.SpeechRecognition = class {
    start() { mics.push(this); }
    abort() { this.closed = true; this.onend?.(); }
  };
  page.SpeechRecognition.prototype.processLocally = false;
  page.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  const synth = page.speechSynthesis = {
    cancelled:0,
    getVoices() { return voices; },
    speak(line) { lines.push(line); },
    cancel() { this.cancelled++; lines.at(-1)?.onerror?.(); }
  };
  const controller = new AbortController();
  t.after(() => {
    assert.equal(getEventListeners(controller.signal,'abort').length,0);
    assert.equal(getEventListeners(page.document,'visibilitychange').length,0);
    assert.equal(getEventListeners(page,'pagehide').length,0);
  });
  return {page,controller,mics,synth,voices,lines};
}

test('browser hooks stay inert without capabilities and require local recognition by default', async t => {
  assert.deepEqual(browserVoice(),{});
  const {page,controller,mics} = fixture(t);
  page.webkitSpeechRecognition = page.SpeechRecognition;
  delete page.SpeechRecognition;
  delete page.webkitSpeechRecognition.prototype.processLocally;
  assert.equal(browserVoice().recognize,undefined);
  assert.equal(browserVoice({allowRemoteRecognition:1}).recognize,undefined);
  const optIn = browserVoice({allowRemoteRecognition:true});
  assert.equal(mics.length,0);
  const request = optIn.recognize(controller);
  mics[0].onerror({error:'not-allowed',message:'sensitive browser error'});
  await assert.rejects(request,{message:'Browser voice unavailable'});
});

test('one final on-device transcript closes capture and ignores late native events', async t => {
  const {controller,mics} = fixture(t);
  const voice = browserVoice({lang:'fr-FR'});
  const first = voice.recognize(controller);
  const mic = mics[0];
  assert.equal(mic.processLocally,true);
  assert.equal(mic.lang,'fr-FR');
  assert.equal(mic.continuous,false);
  assert.equal(mic.interimResults,false);
  const deliver = mic.onresult;
  deliver({results:[{isFinal:false,0:{transcript:'draft'}}]});
  await assert.rejects(browserVoice().recognize(controller),/unavailable/);
  await assert.rejects(voice.speak('Wait',controller),/unavailable/);
  assert.equal(mics.length,1);
  deliver({resultIndex:1,results:[{}, {isFinal:true,0:{transcript:'Bonjour'}}]});
  assert.equal(await first,'Bonjour');
  assert.equal(mic.closed,true);
  assert.equal(mic.onresult,null);
  const second = voice.recognize(controller);
  deliver({results:[{isFinal:true,0:{transcript:'stale'}}]});
  mics[1].onend();
  await assert.rejects(second,/unavailable/);
});

test('a hidden page, lost gesture, abort or failure to force local processing cannot open a mic', async t => {
  const {page,mics,controller} = fixture(t);
  const {recognize} = browserVoice();
  page.document.hidden = true;
  await assert.rejects(recognize(controller),/unavailable/);
  page.document.hidden = false;
  page.navigator.userActivation.isActive = false;
  await assert.rejects(recognize(controller),/unavailable/);
  page.navigator.userActivation.isActive = true;
  const active = recognize(controller);
  page.document.hidden = true;
  page.document.dispatchEvent(new Event('visibilitychange'));
  await assert.rejects(active,{name:'AbortError'});
  assert.equal(mics[0].closed,true);
  page.document.hidden = false;
  Object.defineProperty(page.SpeechRecognition.prototype,'processLocally',{set(){},get(){return false;}});
  await assert.rejects(recognize(controller),/unavailable/);
  controller.abort();
  await assert.rejects(recognize(controller),{name:'AbortError'});
  assert.equal(mics.length,1);
});

test('browser synthesis uses a matching local voice, no fallback to remote or markup', async t => {
  const {voices,lines,synth,controller} = fixture(t);
  const {speak} = browserVoice();
  voices.push({localService:false,lang:'en-US'},{localService:true,lang:'es-ES'});
  await assert.rejects(speak('hello',controller),/unavailable/);
  assert.equal(lines.length,0);
  voices.push({localService:true,lang:'en-GB'},{localService:true,lang:'en-US'});
  const completed = speak('<speak>hello</speak>',controller);
  assert.equal(lines[0].voice,voices[3]);
  assert.equal(lines[0].lang,'en-US');
  assert.doesNotMatch(lines[0].text,/</);
  const late = lines[0].onend;
  late();
  await completed;
  assert.equal(lines[0].onend,null);
  synth.speaking = true;
  await assert.rejects(speak('please wait',controller),/unavailable/);
  assert.equal(synth.cancelled,0);
  synth.speaking = false;
  const active = speak('stop',controller);
  late();
  controller.abort();
  await assert.rejects(active,{name:'AbortError'});
  assert.equal(synth.cancelled,1);
  assert.equal(lines[1].onerror,null);
});

test('pagehide releases the voice turn without draining unrelated queued speech', async t => {
  const {page,synth,voices,controller} = fixture(t);
  voices.push({localService:true,lang:'en-GB'});
  const active = browserVoice().speak('hello',controller);
  synth.speaking = synth.pending = true;
  page.dispatchEvent(new Event('pagehide'));
  await assert.rejects(active,{name:'AbortError'});
  assert.equal(synth.cancelled,0);
});

test('revoking a session grant stops browser capture and leaves a later caller independent', async t => {
  const {mics,controller,synth,voices} = fixture(t);
  const first = createInvocation({tenant:'demo',app:'radio',user:'first',generation:1});
  const second = createInvocation({tenant:'demo',app:'radio',user:'second',generation:2});
  t.after(first.dispose);
  t.after(second.dispose);
  const a = createVoice({enabled:true,identity:first.identity,grant:controller.signal,...browserVoice()});
  const b = createVoice({enabled:true,identity:second.identity,...browserVoice()});
  const draft = a.listen();
  assert.equal(mics.length,1);
  await assert.rejects(b.listen(),{code:'VOICE_UNAVAILABLE'});
  controller.abort();
  await assert.rejects(draft,{name:'AbortError'});
  assert.equal(mics[0].closed,true);
  assert.equal(a.canListen,false);
  voices.push({localService:true,lang:'en-US'});
  const readback = b.speak('Second call');
  first.dispose();
  assert.equal(synth.cancelled,0);
  second.dispose();
  await assert.rejects(readback,{name:'AbortError'});
  assert.equal(synth.cancelled,1);
});
