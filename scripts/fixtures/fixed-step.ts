// Executed against the installed tarball. Check the simulation at every tick,
// independently of the transport-specific paint cadence and wire transcript.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runView,createElement as h} from '@lowtolerance/taf';
import type {Application} from '@lowtolerance/taf/runtime';
import {assertCleanCapture,createTestRandom,recordApp,replayApp} from '@lowtolerance/taf/testing';

function fixture() {
  const states:string[]=[];
  const app:Application<number>=ui=>{
    const random=createTestRandom(1911);
    let x=0, hits=0;
    return runView<number>(ui,()=>h('text',{},'Position '+x+' / '+hits),{
      actions:{left:['a','left'],fire:['space']},
      onAction({name,phase},ctx) {
        assert.equal(phase,'tap');
        assert.equal(ctx.actions?.held(name),false);
        assert.ok(ctx.simulation?.enqueue(name));
      },
      simulation:{tickRate:60,maxFPS:20,maxSteps:12,update(dt,tick,actions,ctx) {
        assert.equal(dt,1000/60);
        assert.equal(ctx.simulation?.tick,tick);
        assert.equal(ctx.simulation?.dropped,0);
        assert.equal(Object.isFrozen(actions),true);
        if (actions.includes('left')) x--;
        if (actions.includes('fire')) hits++;
        states.push(JSON.stringify([tick,x,hits,Math.floor(random()*1024),actions]));
        if (tick===60) ctx.exit(10*x+hits);
      }},
    });
  };
  return {app,states,hash:()=>createHash('sha256').update(states.join('\n')).digest('hex')};
}

let expected:string|undefined;
for (const profile of ['ansi','modern','web'] as const) {
  for (const interval of [25,100,200]) {
    const wait=(ms:number)=>Array.from({length:ms/interval},()=>({advance:interval}));
    const first=fixture(), again=fixture();
    const {trace,capture}=await recordApp(first.app,{profile,mouse:false,debug:true,
      steps:[{key:interval===25?'a':'left'},...wait(200),{key:'space'},...wait(400),
        {key:'left'},...wait(400)]});
    const replay=await replayApp(again.app,trace,{debug:true});
    for (const report of [capture,replay]) {
      assertCleanCapture(report);
      assert.equal(report.result,-19);
      assert.equal(report.debug?.frame?.simulation?.rejected,0);
    }
    assert.equal(first.states.length,60);
    assert.deepEqual(first.states,again.states);
    expected??=first.hash();
    assert.equal(first.hash(),expected);
  }
}
console.log('Installed fixed-step consumer passed 9 seeded state and replay checks',expected);
