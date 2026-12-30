import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {whisper,localSpeech} from '@lowtolerance/taf/ai/voice-local';

function wav(rate=16000,channels=1,metadata=false,frames=80) {
  const bytes = Buffer.alloc((metadata ? 58 : 44)+frames*channels*2);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length-8,4);
  bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);
  bytes.writeUInt16LE(channels,22);
  bytes.writeUInt32LE(rate,24);
  bytes.writeUInt32LE(rate*channels*2,28);
  bytes.writeUInt16LE(channels*2,32);
  bytes.writeUInt16LE(16,34);
  if (metadata) bytes.write('JUNK\x05\x00\x00\x00Alice\x00',36);
  const start = metadata ? 50 : 36;
  bytes.write('data',start);
  bytes.writeUInt32LE(bytes.length-start-8,start+4);
  bytes.writeInt16LE(-123,start+8);
  return bytes;
}

async function fixture(t,respond) {
  const requests = [], played = [];
  const server = createServer(async(req,res)=>{
    const chunks = [];
    for await (const bytes of req) chunks.push(bytes);
    requests.push({method:req.method,url:req.url,headers:req.headers,body:Buffer.concat(chunks)});
    respond(res,requests.length);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const port = server.address().port;
  const speak = localSpeech({port,model:'test',voice:'test-a',play:async(bytes,{signal})=>{
    played.push({bytes:Buffer.from(bytes),signal});
  }});
  return {requests,played,port,speak,recognize:whisper({port,capture:async()=>wav()})};
}

test('loopback dictation and speech use bounded PCM WAV without device metadata',async t=>{
  const {port,requests,played,speak} = await fixture(t,(res,n)=>{
    if (n===1) return res.end('{"text":"  At the café.\\n"}');
    const sample = wav(24000,2,true);
    res.write(sample.subarray(0,31));
    res.end(sample.subarray(31));
  });
  const job = new AbortController();
  const recognize = whisper({port,capture:async({signal})=>{
    assert.equal(signal,job.signal);
    const source = wav(16000,1,true);
    source.writeUInt32LE(0xffffffff,4);
    source.writeUInt32LE(0xffffffff,54);
    return source;
  }});
  assert.equal(requests.length,0);
  assert.equal(await recognize(job),'At the café.');
  await speak('High tide.',job);
  const [input,output] = requests;
  assert.deepEqual(requests.map(r=>[r.method,r.url]),[['POST','/inference'],['POST','/v1/audio/speech']]);
  assert.equal(input.headers.host,'127.0.0.1:'+port);
  assert.equal(output.headers.host,input.headers.host);
  const form = await new Response(input.body,{headers:input.headers}).formData();
  assert.deepEqual([...form.keys()],['file','response_format']);
  assert.equal(form.get('response_format'),'json');
  const file = form.get('file');
  assert.equal(file.type,'audio/wav');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),wav());
  assert.equal(output.headers['content-type'],'application/json');
  assert.deepEqual(JSON.parse(output.body),{
    model:'test',voice:'test-a',input:'High tide.',response_format:'wav',stream:false
  });
  assert.deepEqual(played,[{bytes:wav(24000,2),signal:job.signal}]);
});

test('voice rejects malformed captures and text before any HTTP request',async t=>{
  const {port,speak,requests} = await fixture(t,res=>res.end());
  for (const invalid of [0,65536,1.5,'80/path']) {
    assert.throws(()=>whisper({port:invalid,capture:async()=>wav()}),RangeError);
    assert.throws(()=>localSpeech({port:invalid,model:'ok',voice:'a',play:async()=>{}}),RangeError);
  }
  const badRate = wav(), badFormat = wav();
  badRate.writeUInt32LE(16000,28);
  badFormat.writeUInt16LE(3,20);
  const job = new AbortController();
  for (const sample of [null,Buffer.alloc(44),wav(8000),wav(16000,2),badRate,badFormat,
      wav(16000,1,false,480001),Buffer.alloc(1024*1024+1)]) {
    await assert.rejects(whisper({port,capture:async()=>sample})(job),/Local recognition unavailable/);
  }
  for (const text of ['','\x1b[2J','a'.repeat(8193)]) await assert.rejects(speak(text,job),TypeError);
  assert.equal(requests.length,0);
});

test('voice adapters reject redirects, oversized chunks and invalid responses without playback',async t=>{
  const transcript = ['{"text":"secret","text":"two"}','{"text":"bad\\u001b[2J"}',
    '{"text":"secret","error":"failed"}','{"text":"'+ 'a'.repeat(513)+'"}',Buffer.from([255])];
  const {requests,played,speak,recognize} = await fixture(t,(res,n)=>{
    if (n<=transcript.length) return res.end(transcript[n-1]);
    switch (n-transcript.length) {
      case 1: res.write(' '); return res.end(Buffer.alloc(65536,32));
      case 2: return res.writeHead(307,{location:'/elsewhere'}).end();
      case 3: return res.writeHead(503).end('secret text');
      case 4: return res.end(wav().subarray(0,45));
      case 5: return res.end(wav(96000));
      case 6: res.write(wav()); return res.end(Buffer.alloc(8*1024*1024));
      default: return res.end(wav());
    }
  });
  const job = new AbortController();
  for (let i=0;i<transcript.length+1;i++)
    await assert.rejects(recognize(job),{message:'Local recognition unavailable'});
  for (let i=0;i<5;i++)
    await assert.rejects(speak('secret text',job),{message:'Local speech unavailable'});
  assert.equal(requests.length,transcript.length+6);
  assert.equal(played.length,0);
});

test('abort prevents capture, upload and playback, including during the speech response',async t=>{
  const {promise,resolve} = Promise.withResolvers();
  const {port,requests,played,speak} = await fixture(t,res=>{
    res.write(wav().subarray(0,20));
    resolve();
  });
  const job = new AbortController();
  let captures = 0;
  const recognize = whisper({port,capture:async()=>{
    captures++;
    job.abort();
    return wav();
  }});
  await assert.rejects(recognize(job),{name:'AbortError'});
  await assert.rejects(recognize(job),{name:'AbortError'});
  assert.equal(captures,1);
  assert.equal(requests.length,0);
  const live = new AbortController();
  const pending = speak('Stop here.',live);
  await Promise.race([promise,pending]);
  live.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(requests.length,1);
  assert.equal(played.length,0);
});
