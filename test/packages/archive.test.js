import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {gzipSync} from 'node:zlib';
import {MAX_ARCHIVE_BYTES, readArchive} from '../../src/packages/archive.js';

import {entry, archive, end, gzip} from '../../scripts/fixtures/tar.mjs';

const manifest = entry('package/taf.json','{}');
const app = entry('package/app.js','export default 1');
const reject = bytes => assert.throws(() => readArchive(bytes), /^Error: Invalid app archive \([a-zA-Z0-9 .]+\)$/);

test('read a real offline npm pack including binary data', {timeout:30000}, t => {
  const cwd = mkdtempSync(join(tmpdir(),'taf-pack-'));
  t.after(() => rmSync(cwd,{recursive:true,force:true}));
  // Some npm versions run prepare during pack even with --ignore-scripts.
  // Test lifecycle scripts at the store boundary using a prebuilt archive.
  writeFileSync(join(cwd,'package.json'),JSON.stringify({
    name:'taf-archive-test', version:'1.0.0', private:true,
  }));
  writeFileSync(join(cwd,'taf.json'),'{}');
  writeFileSync(join(cwd,'app.js'),'throw Error("should never load")');
  const asset = Buffer.from([0,128,255,10,13]);
  writeFileSync(join(cwd,'raw.bin'),asset);
  const cli = process.env.npm_execpath ?? join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  const args = ['pack','--json','--offline','--ignore-scripts','--no-audit','--no-fund'];
  const output = existsSync(cli)
    ? execFileSync(process.execPath,[cli,...args],{cwd})
    : execFileSync('npm',args,{cwd});
  const [{filename}] = JSON.parse(output);
  const files = readArchive(readFileSync(join(cwd,filename)));
  assert.deepEqual([...files.keys()].sort(),['app.js','package.json','raw.bin','taf.json']);
  assert.deepEqual(files.get('raw.bin'),asset);
  assert.equal(files.get('taf.json').toString(),'{}');
});

test('Git-style wrapper, directory and global PAX commit comment are stripped', () => {
  const root = 'Owner-Demo-1234';
  const comment = entry('pax_global_header','52 comment='+'f'.repeat(40)+'\n','g');
  const dir = entry(root+'/','','5');
  const descriptor = entry(root+'/taf.json','{}');
  const content = entry('index.js','hello','0',header => header.write(root+'/source',345));
  const bytes = archive(comment,dir,descriptor,content,entry(root+'/source/','','5'),entry(root+'/.gitignore'));
  const files = readArchive(new Uint8Array(bytes));
  assert.deepEqual([...files.keys()],['taf.json','source/index.js','.gitignore']);
  assert.equal(files.get('source/index.js').toString(),'hello');
  reject(archive(comment,comment,dir,descriptor,content));
  reject(archive(entry('pax_global_header','19 path=outside.js\n','g'),manifest,app));
  reject(archive(entry('other','52 comment='+'0'.repeat(40)+'\n','g'),manifest,app));
});

test('reject ambiguous paths, invalid wrappers, unsafe names, and hidden header suffixes', () => {
  for (const path of [
    '/abs', '../file', 'package/../file', 'package/folder/./x', 'package//file',
    'package/file/', 'package/C:/boot', 'package/ads:stream', 'package/dir\\name',
    'package/COM1.txt', 'package/aux .js', 'package/con', 'package/Nul',
    'package/trailing.', 'package/trailing ', 'package/ space', 'package/f\nile',
    'package/a\0b', 'package/\xe1pp', 'package/'+'a/'.repeat(32)+'x',
    'unwrapped', 'PACKAGE/name', 'other/name',
  ]) reject(archive(manifest,app,entry(path)));
  reject(archive(manifest,app,entry('file','','0',h => h.write('package/..',345))));
  reject(archive(manifest,app,entry('x'.repeat(100),'','0',h => h.write('package/'+'b'.repeat(145),345))));
});

test('reject duplicates and both orders of file, directory and case collisions', () => {
  const file = entry('package/src'), dir = entry('package/src/','','5');
  const nested = entry('package/src/main.js');
  for (const extras of [
    [manifest], [entry('package/TAF.JSON')], [file,nested], [nested,file], [dir,file],
    [dir,dir], [nested,entry('package/Src/next.js')], [dir,entry('package/SRC/','','5')],
  ]) reject(archive(manifest,app,...extras));
});

test('reject links, devices, unsupported extensions and data in directory records', () => {
  for (const type of ['1','2','3','4','6','7','g','x','L','K','S'])
    reject(archive(manifest,app,entry('package/secret','',type)));
  reject(archive(manifest,app,entry('package/x','','0',h => h.write('target',157))));
  reject(archive(manifest,app,entry('package/x','','0',h => h.write('0000001',329))));
  reject(archive(manifest,app,entry('package/x/','bytes','5')));
});

test('reject invalid headers, checksums, padding, incomplete endings and hidden entries', () => {
  const damaged = Buffer.from(app);
  damaged[1] ^= 1;
  const padding = Buffer.from(app);
  padding[padding.length-1] = 1;
  reject(archive(manifest,damaged));
  reject(archive(manifest,padding));
  for (const mutate of [
    h => h.write('wrong',257), h => h[511] = 1, h => h[124] = 128,
    h => h.write('00000000008',124), h => h.write('00000010000',124),
    h => h.write('000\x000011',100),
  ]) reject(archive(manifest,entry('package/x','','0',mutate)));
  reject(gzip(manifest,app));
  reject(gzip(manifest,app,Buffer.alloc(512)));
  reject(gzip(manifest,app,end,app,end));
  reject(gzip(manifest,app,end,Buffer.of(0)));
  reject(archive(manifest,app).subarray(0,-4));
  reject(Buffer.concat([archive(manifest,app),Buffer.of(0,1)]));
  reject(Buffer.concat([archive(manifest,app),archive(manifest,app)]));
});

test('enforce descriptor, payload and archive budgets before accepting a package', () => {
  reject('not bytes');
  reject(Buffer.alloc(0));
  reject(Buffer.alloc(MAX_ARCHIVE_BYTES+1));
  reject(archive(app));
  reject(archive(manifest,entry('package/assets/','','5')));
  reject(archive(entry('package/sub/taf.json'),app));
  reject(archive(entry('package/taf.json',Buffer.alloc(8193)),app));
  reject(archive(manifest,entry('package/large',Buffer.alloc(8*1024*1024+1))));
  const many = Array.from({length:2047},(_,i) => entry('package/item-'+i));
  assert.equal(readArchive(archive(manifest,...many)).size,2048);
  reject(archive(manifest,app,...many));
  assert.throws(() => readArchive(gzipSync(Buffer.alloc(32*1024*1024+1),{level:1})),/oversized gzip/);
});
