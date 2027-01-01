import assert from 'node:assert/strict';
import test from 'node:test';
import {windowsVoice} from '@lowtolerance/taf/ai/voice-windows';

test('Windows voice rejects bad hooks, phrases and speech before starting PowerShell',async()=>{
  for (const phrases of [[],new Array(1),[''],['a\r'],['a'.repeat(81)],Array(129).fill('yes')])
    assert.throws(()=>windowsVoice({phrases}),TypeError);
  for (const options of [{capture:null},{play:true}]) assert.throws(()=>windowsVoice(options),TypeError);
  const voice = windowsVoice({play:()=>assert.fail('unexpected playback')});
  const {signal} = new AbortController();
  for (const text of ['',' ','\x1b[2J','a'.repeat(8193),123])
    await assert.rejects(voice.speak(text,{signal}),TypeError);
});

test('Windows voice ignores cancelled requests without touching local devices or hooks',async()=>{
  const unused = ()=>assert.fail('unexpected device access');
  const voice = windowsVoice({capture:unused,play:unused});
  const signal = AbortSignal.abort();
  await assert.rejects(voice.recognize({signal}),{name:'AbortError'});
  await assert.rejects(voice.speak('Weather report',{signal}),{name:'AbortError'});
  if (process.platform!=='win32') {
    const live = new AbortController();
    await assert.rejects(voice.recognize(live),/Windows desktop required/);
    await assert.rejects(voice.speak('Weather report',live),/Windows desktop required/);
  }
});

const desktop = {skip:process.platform!=='win32' && 'Requires Windows System.Speech'};
const phrase = 'weather report';

async function synthesize(signal) {
  let wave;
  const voice = windowsVoice({play:(bytes,options)=>{
    assert.equal(options.signal,signal);
    wave = bytes;
  }});
  await voice.speak(phrase,{signal});
  assert.ok(wave.length>1024);
  assert.equal(wave.toString('ascii',0,4),'RIFF');
  assert.equal(wave.toString('ascii',8,12),'WAVE');
  assert.ok(wave.subarray(128).some(sample=>sample!==0));
  return wave;
}

test('Windows System.Speech synthesizes a phrase to an in-memory WAV',desktop,async t=>{
  try { await synthesize(AbortSignal.timeout(30000)); }
  catch (error) {
    if (error.code==='VOICE_MISSING') return t.skip(error.message);
    throw error;
  }
});

test('Windows System.Speech recognizes a synthesized phrase with no microphone',desktop,async t=>{
  const signal = AbortSignal.timeout(45000);
  try {
    const wave = await synthesize(signal);
    const voice = windowsVoice({
      phrases:[phrase,'open the gate'],
      capture:options=>{
        assert.equal(options.signal,signal);
        return wave;
      }
    });
    assert.equal((await voice.recognize({signal})).toLowerCase(),phrase);
  } catch (error) {
    if (error.code==='VOICE_MISSING') return t.skip(error.message);
    throw error;
  }
});

test('Windows voice stops the process and rejects bad capture data without device fallback',desktop,async()=>{
  const controller = new AbortController();
  const voice = windowsVoice({play:()=>assert.fail('late audio'),capture:()=>new Uint8Array(128)});
  await assert.rejects(voice.recognize(controller),/Expected WAV/);
  const task = voice.speak('Weather report',controller);
  controller.abort();
  await assert.rejects(task,{name:'AbortError'});
});
