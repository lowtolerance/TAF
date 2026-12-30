import {checkJSON} from './check-json.mjs';
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {captureApp,createTestClock,assertCleanCapture} from '@lowtolerance/taf/testing';
import {native,root,sources} from './targets.mjs';
import {fetchInt} from './portable-http.mjs';
import {pack} from './protocol.mjs';

export function buildHTTP(dir) {
  const win=process.platform==='win32',exe=join(dir,win?'http.exe':'http');
  execFileSync(process.env.CC||(win?'gcc':'cc'),['-std=c11','-Wall','-Wextra','-Werror','-O2',
    '-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1','-I',native,
    ...[...sources,'taf_http.c','taf_json.c'].map(f=>join(native,f)),join(root,'esp32s3/native/http_test.c'),
    '-o',exe,...(win?['-lws2_32']:[])],{stdio:'inherit'});

  return exe;
}
export async function checkHTTP(dir,exe,index,view) {
  await checkJSON(dir,exe);
  let code=200,body='137',hits=0;
  const server=createServer((req,res)=>{
    assert.equal(req.method,'GET');
    assert.equal(req.url,'/tempo');
    hits++;
    res.writeHead(code,{'Content-Length':body.length,Connection:'close',Location:'/other'});
    res.write(body.slice(0,1));
    setImmediate(()=>res.end(body.slice(1)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const {port}=server.address();
  const run=async mode=>Buffer.from((await promisify(execFile)(exe,[port,index+3,mode].map(String),{timeout:10000})).stdout,'hex');
  async function capture(get,steps=[{key:'enter'}]) {
    const clock=createTestClock();
    const report=await captureApp(ui=>view(ui,clock,get),{clock,cols:40,rows:15,mouse:false,steps});
    assertCleanCapture(report);
    assert.equal(clock.pending,0);
    return pack(report.frame);
  }
  try {
    for (const [status,text,expected] of [[200,'137',137],[200,'0',0],[503,'busy',-503],[302,'123',-302],[200,'12345',-0],[200,'x',-0]]) {
      code=status;
      body=text;
      const success=status===200&&/^\d{1,4}$/.test(text);
      const result=await fetchInt('/tempo',AbortSignal.timeout(3000),port).then(value=>({value}),error=>({error}));
      assert.deepEqual(result,success?{value:expected}:{error:-expected});
      const desktop=await capture(()=>success?Promise.resolve(result.value):Promise.reject(result.error));
      assert.deepEqual(await run(0),desktop);
      if (expected===137) assert.deepEqual(await run(4),desktop);
    }
    assert.equal(hits,13);
    const unavailable=await capture(()=>Promise.reject(0));
    assert.deepEqual(await run(1),unavailable);
    assert.deepEqual(await run(3),unavailable);
    await run(2);
    const signals=[];
    const wait=(path,signal)=>new Promise((resolve,reject)=>{
      assert.equal(path,'/tempo');
      signals.push(signal);
      signal.addEventListener('abort',()=>reject(0),{once:true});
    });
    await capture(wait,[{key:'enter'},{key:'enter'}]);
    assert.equal(signals.length,2);
    assert.ok(signals.every(s=>s.aborted));
    assert.deepEqual(await capture(wait,[{key:'enter'},{advance:3000}]),unavailable);
    console.log('Portable HTTP passed loopback GET, errors, redirects, body bounds, retry, timeout, exit and offline parity');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
