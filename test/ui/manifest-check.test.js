import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';

test('taf check validates data only and rejects bad or oversized descriptors',t=>{
  const cwd = mkdtempSync(join(tmpdir(),'TAF reader '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
  function check(body) {
    writeFileSync(join(cwd,'taf.json'),body);
    return spawnSync(process.execPath,[cli,'check'],{cwd,encoding:'utf8',timeout:10000});
  }
  const m = {id:'example.reader',version:'1.0.0',entry:'reader',taf:'^1.3.0',schema:1,label:'Notes'};
  const ok = check(JSON.stringify(m));
  assert.equal(ok.status,0);
  assert.match(ok.stdout,/example[.]reader@1.0.0/);
  for(const value of ['bad\x1b[31m', 'x'.repeat(8193),Buffer.from([0xff]),
      JSON.stringify({...m,entry:'../reader'}), JSON.stringify({...m,taf:'^1.4.0'})]) {
    const result = check(value);
    assert.equal(result.status,1);
    assert.doesNotMatch(result.stderr,/\x1b/);
  }
});
