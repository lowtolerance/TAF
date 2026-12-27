import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import {examples,root} from '../../src/dev/project.js';
import {loadApp} from '../../src/dev/load.js';

// Follow the gallery automatically. These extra entry points use their own hosts.
const extra = ['reader','bitmap','animation','surface','spectator','pulse-lab/src','atlas-jsx'];
const entries = [...examples,...extra.map(name=>({
  name, entry:join(root,'examples',name,name==='atlas-jsx'?'pilot.js':'app.js'),
  exportName:name==='atlas-jsx'?'atlas':'default',
}))];
for(const entry of entries) test('client profiles / '+entry.name,async t=>{
  if (entry.icon==='database') {
    const sqlite=await import('node:sqlite').catch(()=>null);
    if (!sqlite?.DatabaseSync.prototype.setAuthorizer) return t.skip('SQLite authorization unavailable');
  }
  const app=await loadApp(entry);
  for (const profile of ['ansi','modern','web']) {
    const result=await captureApp(ui=>{
      const c=ui.capabilities;
      assert.equal(c.encoding,profile==='ansi'?'cp437':'utf8');
      assert.equal(c.cells,profile==='web');
      assert.equal(c.audio.supported,false);
      return app(ui);
    },{profile,cols:80,rows:25,mouse:profile!=='ansi',reducedMotion:true,timeoutMs:15000});
    assertCleanCapture(result);
    assert.ok(result.text.trim(),profile);
    const bytes=Buffer.from(result.wireBase64,'base64');
    assert.equal(bytes.length===0,profile==='web');
    assert.doesNotMatch(bytes.toString('latin1'),/\x1b(?:_G|\]52;|\[c|\[>11u|_SyncTERM:)/);
  }
});
