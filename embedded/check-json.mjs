import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'node:https';
import tls from 'node:tls';
import {fetchJSON} from './portable-http.mjs';

export async function checkJSON(dir,exe) {
  const key=join(dir,'test.key'),cert=join(dir,'test.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],
    {stdio:'pipe'});
  let body='{"x":7}',code=200,type='application/json',hits=0;
  const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
    hits++;
    assert.equal(req.url,'/data');
    res.writeHead(code,{'Content-Type':type,Location:'/redirect',Connection:'close'});
    res.write(body.slice(0,1));
    res.end(body.slice(1));
  });
  const roots=tls.getCACertificates('default');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint='https://127.0.0.1:'+server.address().port+'/data|';
  const read=field=>fetchJSON(endpoint+field,AbortSignal.timeout(5000));
  try {
    await assert.rejects(read('x'),e=>e.cause?.code==='DEPTH_ZERO_SELF_SIGNED_CERT');
    assert.equal(hits,0);
    tls.setDefaultCACertificates([...roots,readFileSync(cert,'utf8')]);
    for (const [data,path,result] of [
      ['{"x":7}','x',7],['{"x":[null,{"v":false}]}','x.1.v',0],
      ['[{"x":true}]','0.x',1],['{"\\u0078":1e2,"z":"abc"}','x',100],
      ['{"x":1,"x":23}','x',23],['{"x":2,"x":null}','x',-1],
      ['{"x":-1}','x',-1],['{"x":2.5}','x',-1],['{"x":10000}','x',-1],
      ['{"x":99}bad','x',-1],['{"x":"3"}','x',-1],['{"x":3,}','x',-1],
      ['{"x":1,"z":"oops','x',-1],['{"x":{}}','x.value',-1],
      ['{"x":2,"z":'+'['.repeat(12)+'0'+']'.repeat(12)+'}','x',-1],
    ]) {
      body=data;
      const c=execFileSync(exe,['0','0','5',path],{input:body,encoding:'utf8'});
      assert.equal(Number(c),result,data);
      assert.equal(await read(path).catch(()=>-1),result,data);
    }
    const plan='@t,8,-1,0:label;a,2,-1,0:rows;t,5,1,0:rows.0.name;d,2,1,0:rows.0.n;d,0,1,1:rows.1.n';
    for (const [data,expected] of [
      [{label:'abcdefghij',rows:[]},['abcdefgh','0','','','']],
      [{label:'a"b/\\c',rows:[{name:'First!',n:-1.125}]},['a"b/\\c','1','First','-1.13','']],
      [{label:'ç\n😀',rows:[{name:'tab\t',n:-0.001},{n:2.5},{}]},['ç?😀','2','tab?','0.00','3']],
      [{label:'a',rows:[{name:'n',n:9999.999}]},null],
      [{label:1,rows:[]},null], [{label:'ok',rows:[{}]},null], [{label:'ok',rows:{}},null],
    ]) {
      body=JSON.stringify(data);
      const out=execFileSync(exe,['0','0','5',plan],{input:body,encoding:'utf8'});
      assert.deepEqual(out==='error'?null:out.split(/\r?\n/).slice(0,5),expected);
      assert.deepEqual(await read(plan).catch(()=>null),expected);
    }
    console.log('HTTPS JSON strings, signed decimals, objects and bounded array projection passed');
    for (const [raw,expected] of [
      ['{"s":"caf\\u00e9 \\ud83c\\udfb8"}','café 🎸'],
      ['{"s":"\\uD800"}',null],
      [JSON.stringify({s:'ñ'.repeat(79)+'🎸'}),'ñ'.repeat(79)],
      [JSON.stringify({s:'東京'.repeat(20)}),'東京'.repeat(20)]
    ]) {
      body=raw;
      const spec='@t,160,-1,0:s';
      const out=execFileSync(exe,['0','0','5',spec],{input:body,encoding:'utf8'});
      assert.equal(out==='error'?null:out.split(/\r?\n/)[0],expected);
      assert.equal(await read(spec).then(v=>v[0],()=>null),expected);
    }
    code=302;
    await assert.rejects(read('x'),e=>e===302);
    code=200;
    body='{"x":1}';
    type='text/plain';
    await assert.rejects(read('x'),e=>e===0);
    type='application/vnd.example+json; charset=utf-8';
    assert.equal(await read('x'),1);
    body+=' '.repeat(16384);
    await assert.rejects(read('x'),e=>e===0);
    console.log('HTTPS trust, redirect denial, size limits and native JSON parity passed');
  } finally {
    tls.setDefaultCACertificates(roots);
    server.closeAllConnections();
    server.close();
  }
}
