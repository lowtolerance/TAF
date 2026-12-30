import assert from 'node:assert/strict';
import test from 'node:test';
import {createShareLinks} from '@lowtolerance/taf/share';

test('public snapshots strip host secrets, bind page, app and schema, and require explicit validation',()=>{
  const app='demo.grid',baseURL='https://example.test/demo/?ticket=secret#private';
  const links=createShareLinks({app,baseURL}), value={label:'é 漢字 #/🌊',n:4};
  const url=links.href(value), hash=new URL(url).hash;
  assert.equal(url,'https://example.test/demo/'+hash);
  assert.deepEqual(links.read(url,x=>{x.n=3;return true;}),value);
  assert.deepEqual(links.read(hash,()=>true),value);
  assert.equal(links.read(hash,()=>1),undefined);
  assert.equal(links.read(hash,()=>{throw Error()}),undefined);
  assert.equal(links.read(url.replace('/demo/','/else/'),()=>true),undefined);
  assert.equal(createShareLinks({app,version:2}).read(hash,()=>true),undefined);
  assert.equal(createShareLinks({app:'demo.table'}).read(hash,()=>true),undefined);
  assert.equal(createShareLinks({app}).href(value),hash);
});
test('untrusted links have hard limits and no fallback to another scheme',()=>{
  const app='test';
  for (const baseURL of ['file:///users/private','javascript:void(0)','http://public.test/','https://user:pass@example.test/'])
    assert.throws(()=>createShareLinks({app,baseURL}));
  const links=createShareLinks({app}),prefix='#taf/test/1/';
  assert.throws(()=>links.href('x'.repeat(2048)));
  assert.throws(()=>links.href({bad:Infinity}));
  for (const link of [null,'','#','data:text/html,',prefix+'!',prefix+'x'.repeat(5000),prefix+'AA',
      prefix+Buffer.from('{"x":1,"x":2}').toString('base64url')])
    assert.equal(links.read(link,()=>assert.fail('invalid data was delivered')),undefined);
});
