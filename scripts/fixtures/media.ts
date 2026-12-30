// Exercise both M2 media APIs through the installed package.
import assert from 'node:assert/strict';
import {createSurface,createTilemap,createElement as h,Surface,runView,type MapSprite} from '@lowtolerance/taf';
import {createAudio} from '@lowtolerance/taf/audio';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';

const tile=createSurface(1,1);
tile.set(0,0,'.');
const marker=createSurface(1,1);
marker.set(0,0,'X');
const world=createTilemap({cols:8,rows:1,width:5,height:1,tiles:[tile],cells:new Int16Array(8)});
const sprite:MapSprite={id:'marker',x:3,y:0,frame:marker,zIndex:1};
const view={x:2,sprites:[sprite]};
assert.deepEqual(world.paint(view),[{x:0,y:0,w:5,h:1}]);
assert.deepEqual(world.paint(view),[]);
assert.equal(world.hitTest(1,0),'marker');
const calls:string[]=[];
const audio=createAudio({granted:true,consent:true,effects:true,assets:['probe'],
  adapter:{latencyMs:10,start(_token,id){calls.push(id);},stop(){calls.push('stop');}}});
const report=await captureApp(ui=>runView(ui,()=>h(Surface,{frame:world.frame}),{
  simulation:{audio,cues:[{name:'move',asset:'probe'}],maxVoices:1,tickRate:20,
    update(_dt,tick,_actions,ctx) {
      const controls=ctx.simulation?.audio;
      assert.ok(controls);
      if (tick===1) assert.equal(controls.cue('move'),true);
      if (tick===2) {
        assert.equal(controls.stats().started,1);
        controls.mute();
        assert.equal(controls.cue('move'),false);
        ctx.exit();
      }
    }},
}),{profile:'ansi',steps:[{advance:50},{advance:50}]});
assertCleanCapture(report);
assert.match(report.text,/\.X\.\.\./);
assert.deepEqual(calls,['probe','stop']);
audio.dispose();
