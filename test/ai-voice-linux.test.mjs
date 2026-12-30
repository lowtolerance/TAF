import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {linuxVoice} from '@lowtolerance/taf/ai/voice-linux';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVoice} from '@lowtolerance/taf/ai/voice';

test('Linux voice rejects invalid desktop settings and cancelled audio before access',async()=>{
  for (const options of [{seconds:0},{seconds:31},{seconds:1.5},{port:0},{capture:true},{play:'speaker'}])
    assert.throws(()=>linuxVoice(options));
  const voice=linuxVoice({capture:()=>assert.fail(),play:()=>assert.fail()});
  const signal=AbortSignal.abort();
  await assert.rejects(voice.recognize({signal}),{name:'AbortError'});
  await assert.rejects(voice.speak('Late',{signal}),{name:'AbortError'});
  await assert.rejects(voice.speak('!!!',new AbortController()),TypeError);
});

test('Linux Flite renders the radio reply into a real 16 kHz PCM waveform without a speaker',t=>{
  if (process.platform!=='linux') return t.skip('Requires Linux');
  const filters=spawnSync('ffmpeg',['-hide_banner','-filters'],{encoding:'utf8',timeout:8000});
  if (!/\bflite\b/.test(filters.stdout??'')) return t.skip('FFmpeg Flite is unavailable');
  const host=createInvocation({tenant:'demo',app:'channel8',user:'keeper',generation:1});
  t.after(host.dispose);
  let heard=false;
  const voice=createVoice({enabled:true,identity:host.identity,...linuxVoice({play:bytes=>{
    const wave=Buffer.from(bytes);
    assert.equal(wave.toString('ascii',0,4),'RIFF');
    assert.equal(wave.readUInt32LE(4),wave.length-8);
    assert.equal(wave.readUInt32LE(24),16000);
    const data=wave.indexOf('data',12);
    assert.equal(wave.readUInt32LE(data+4),wave.length-data-8);
    assert.ok(wave.length>16000 && wave.subarray(data+8).some(value=>value>20));
    heard=true;
  }})});
  return voice.speak("It's the night ferry. Two flashes! [;;] ' : ").then(()=>assert.ok(heard));
});
