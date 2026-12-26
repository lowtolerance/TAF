// Local signed fixtures only. Use the editor's selected record as the source
// of truth. A denial alone never identifies a permitted item or grants access.
import assert from 'node:assert/strict';
import {intentsFor,openItem} from '@lowtolerance/taf/intents';
import {assertCleanCapture,diffSnapshots,recordApp,replayApp} from '@lowtolerance/taf/testing';
import {intentHost} from './fixtures/intent-host.mjs';

const editor='sample.editor', reader='sample.reader', open=openItem(reader);
const caller={tenant:'fixture',user:'synthetic-guest'};
const topic={id:'selected-topic',label:'old-alias'};
const steps=[{key:'enter'},{key:'enter'}];

// Only these fixed phase and profile labels are safe to report on failure.
const progress={};
async function rehearse(profile) {
  Object.assign(progress,{profile,phase:'setup'});
  let selected=topic, field='label';
  const fixture=intentHost({
    apps:{
      [editor]:{async app(ui) {
        const {navigation}=intentsFor(ui);
        ui.screen.put(0,0,'Editor');
        ui.screen.put(0,1,'Enter to read');
        ui.flush();
        assert.equal((await ui.key()).name,'enter');
        const accepted=await navigation.open(navigation.href('read',{id:selected[field]}));
        if (!accepted) {
          ui.screen.put(0,1,'Visit denied ');
          ui.flush();
          assert.equal((await ui.key()).name,'enter');
        }
        ui.screen.put(0,1,accepted ? 'Visit completed' : 'Visit denied ');
        ui.flush();
        return accepted;
      }},
      [reader]:{actions:['open'],async app(ui) {
        assert.deepEqual(intentsFor(ui).receive(open),{source:editor,input:topic.id});
        ui.screen.clear();
        ui.screen.put(0,0,'Reader');
        ui.flush();
        assert.equal((await ui.key()).name,'enter');
        return 'opened';
      }},
    },
    intents:{
      contracts:[open],
      routes:[{name:'read',path:'/read/:id',intent:open,input:to=>to.params.id}],
      authorize:q=>q.user===caller.user && q.tenant===caller.tenant && q.source===editor && q.target===reader,
      authorizeInput:(_,id)=>id===topic.id,
    },
  });

  const start=ui=>fixture.host.catalog({...caller,signal:ui.signal}).launch(editor,ui.push);
  const resources={active:()=>fixture.host.active};
  const options={profile,cols:40,rows:14,reducedMotion:true,steps,resources};
  function check(capture,accepted) {
    assertCleanCapture(capture);
    assert.equal(capture.result,accepted);
    assert.equal(capture.exited,true);
    assert.match(capture.text,/^Editor/);
    const status=capture.text.split('\n')[1].trim();
    assert.equal(status,accepted ? 'Visit completed' : 'Visit denied');
    return status;
  }
  try {
    progress.phase='diagnose';
    const failed=await recordApp(start,options);
    const before=check(failed.capture,false);
    const denial=fixture.events().find(e=>e.app===editor && e.peer===reader && e.service==='intents' &&
      e.intent===open.action && e.intentVersion===String(open.version) && e.operation==='send' && e.outcome==='denied');
    assert.equal(denial?.reason,'INTENT_DENIED');
    check(await replayApp(start,failed.trace,{resources}),false);

    // The selected topic is known independently. Fix only the caller mapping.
    assert.notEqual(selected[field],selected.id);
    progress.phase='repair';
    field='id';
    const repaired=await recordApp(start,options);
    const after=check(repaired.capture,true);
    check(await replayApp(start,repaired.trace,{resources}),true);
    const diffs=failed.trace.checkpoints.map(({snapshot},i)=>
      diffSnapshots(snapshot,repaired.trace.checkpoints[i].snapshot));
    const step=diffs.findIndex(diff=>!diff.equal);
    assert.equal(step,1);
    assert.ok(diffs[step].changedCells>0);

    // Replay the denied destination through the corrected editor and same ACL.
    progress.phase='control';
    selected={id:topic.label};
    check(await replayApp(start,failed.trace,{resources}),false);
    const audit=fixture.events();
    assert.equal(audit.filter(e=>e.app===reader && e.action==='launch' && e.outcome==='allowed').length,2);
    assert.deepEqual(audit.filter(e=>e.operation==='send').map(e=>e.outcome),
      ['denied','denied','allowed','allowed','denied']);
    assert.doesNotMatch(JSON.stringify(audit),/selected-topic|old-alias|\/read\//);
    // Omit raw audit records, input values, timestamps and private frame data.
    return {profile,step,code:denial.reason,before,after,changedCells:diffs[step].changedCells,
      replayed:true,controlDenied:true,active:fixture.host.active};
  } finally { fixture.close(); }
}

try {
  const checks=[];
  for (const profile of ['ansi','web']) checks.push(await rehearse(profile));
  console.log(JSON.stringify({schema:1,ok:true,source:editor,target:reader,action:open.action,
    version:open.version,steps,repair:{field:'item',from:'label',to:'id'},checks}));
} catch {
  // Do not forward exceptions, local paths or payloads over the JSON channel.
  console.log(JSON.stringify({schema:1,ok:false,error:{code:'TAF_INTENT_REHEARSAL',...progress}}));
  process.exitCode=1;
}
