import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

test('signed handoff repair produces reproducible redacted evidence and preserves the denied control',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'taf rehearsal '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:5}));
  const script=fileURLToPath(new URL('../../scripts/check-agent-intents.mjs',import.meta.url));
  const run=()=>execFileSync(process.execPath,[script],{cwd,encoding:'utf8',timeout:30000});
  const evidence=run();
  assert.equal(run(),evidence,'Evidence changed with a fresh disposable publisher');
  assert.deepEqual(readdirSync(cwd),[]);
  assert.doesNotMatch(evidence,/synthetic-guest|selected-topic|old-alias|\/read\/|sha256|keyId|reviewId|wireBase64/);
  const report=JSON.parse(evidence);
  assert.equal(report.schema,1);
  assert.equal(report.ok,true);
  assert.deepEqual([report.source,report.target,report.action,report.version],
    ['sample.editor','sample.reader','open',1]);
  assert.deepEqual(report.repair,{field:'item',from:'label',to:'id'});
  assert.deepEqual(report.steps,[{key:'enter'},{key:'enter'}]);
  assert.deepEqual(report.checks.map(check=>check.profile),['ansi','web']);
  for (const check of report.checks) {
    assert.equal(check.code,'INTENT_DENIED');
    assert.equal(check.step,1);
    assert.equal(check.before,'Visit denied');
    assert.equal(check.after,'Visit completed');
    assert.ok(check.changedCells>0);
    assert.equal(check.replayed,true);
    assert.equal(check.controlDenied,true);
    assert.equal(check.active,0);
  }
});
