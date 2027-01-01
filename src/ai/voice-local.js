import {parseUniqueJSON} from '../services/json.js';

function endpoint(port,path) {
  if (!Number.isInteger(port) || port<1 || port>65535) throw new RangeError('Invalid port');
  return 'http://127.0.0.1:'+port+path;
}

// Check actual decoded bytes, including chunked and compressed responses.
async function post(url,body,signal,limit) {
  const response = await fetch(url,{
    method:'POST',body,signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    headers:typeof body==='string' ? {'Content-Type':'application/json'} : {}
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('Voice HTTP error');
  }
  let bytes = new Uint8Array(16384), size = 0;
  for await (const chunk of response.body) {
    const end = size+chunk.byteLength;
    if (end>limit) throw new RangeError('Voice response too large');
    if (end>bytes.length) {
      const next = new Uint8Array(Math.min(limit,Math.max(end,bytes.length*2)));
      next.set(bytes);
      bytes = next;
    }
    bytes.set(chunk,size);
    size = end;
  }
  signal.throwIfAborted();
  return bytes.subarray(0,size);
}

// Validate one PCM stream. Rebuild a minimal WAV so capture metadata (e.g.
// device names) never reaches the server and playback receives only audio.
function wav(bytes,capture) {
  const invalid = ()=>{ throw new TypeError('Invalid PCM WAV'); };
  if (!(bytes instanceof Uint8Array) || bytes.length<46 || (capture && bytes.length>1024*1024)) invalid();
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16 = i=>view.getUint16(i,true), u32 = i=>view.getUint32(i,true);
  const tag = i=>String.fromCharCode(bytes[i],bytes[i+1],bytes[i+2],bytes[i+3]);
  // Piped capture tools can use unknown RIFF and final data lengths.
  const unknown = size=>capture && size===0xffffffff;
  if (tag(0)!=='RIFF' || (!unknown(u32(4)) && u32(4)!==bytes.length-8) || tag(8)!=='WAVE') invalid();
  let fmt, samples;
  for (let pos=12;pos<bytes.length;) {
    if (pos+8>bytes.length) invalid();
    const type = tag(pos), start = pos+8;
    let size = u32(pos+4);
    if (type==='data' && unknown(size)) size = bytes.length-start;
    pos = start+size+(size%2);
    if (pos>bytes.length) invalid();
    if (type==='fmt ') {
      if (fmt || !(size===16 || (size===18 && u16(start+16)===0))) invalid();
      const channels = u16(start+2), rate = u32(start+4);
      if (u16(start)!==1 || u16(start+14)!==16 || ![1,2].includes(channels) ||
          rate<8000 || rate>48000 || u16(start+12)!==channels*2 || u32(start+8)!==rate*channels*2 ||
          (capture && (channels!==1 || rate!==16000))) invalid();
      fmt = start;
    } else if (type==='data') {
      if (!fmt || samples || !size || size%u16(fmt+12) || (capture && size>30*32000)) invalid();
      samples = bytes.subarray(start,start+size);
    }
  }
  if (!samples) invalid();
  const result = new Uint8Array(44+samples.length);
  const header = new DataView(result.buffer);
  result.set(bytes.subarray(0,12));
  header.setUint32(4,result.length-8,true);
  result.set(bytes.subarray(fmt-8,fmt+16),12);
  header.setUint32(16,16,true);
  result.set([100,97,116,97],36); // data
  header.setUint32(40,samples.length,true);
  result.set(samples,44);
  return result;
}

const printable = (text,limit)=>typeof text==='string' && text.length<=limit && text.trim() &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text);

export function whisper({capture,port=8081}={}) {
  const url = endpoint(port,'/inference');
  if (typeof capture!=='function') throw new TypeError('Expected a capture binding');
  return async function recognize({signal}) {
    signal.throwIfAborted();
    try {
      const sample = await capture({signal});
      signal.throwIfAborted();
      const form = new FormData();
      form.set('file',new Blob([wav(sample,true)],{type:'audio/wav'}),'speech.wav');
      form.set('response_format','json');
      const bytes = await post(url,form,signal,64*1024);
      const value = parseUniqueJSON(new TextDecoder('utf-8',{fatal:true}).decode(bytes),'Duplicate field');
      const text = value?.text?.trim();
      if (value?.error || !printable(text,512)) throw new Error('Invalid transcript');
      return text;
    } catch {
      // Parser, server and device diagnostics can include private speech.
      signal.throwIfAborted();
      throw new Error('Local recognition unavailable');
    }
  };
}

export function localSpeech({play,model,voice,port=8880}={}) {
  const url = endpoint(port,'/v1/audio/speech');
  if (typeof play!=='function' || !printable(model,128) || !printable(voice,128))
    throw new TypeError('Expected a playback binding, model and voice');
  return async function speak(input,{signal}) {
    signal.throwIfAborted();
    if (!printable(input,8192)) throw new TypeError('Invalid speech text');
    try {
      const body = JSON.stringify({model,voice,input,response_format:'wav',stream:false});
      const bytes = await post(url,body,signal,8*1024*1024);
      signal.throwIfAborted();
      await play(wav(bytes,false),{signal});
      signal.throwIfAborted();
    } catch {
      signal.throwIfAborted();
      throw new Error('Local speech unavailable');
    }
  };
}
