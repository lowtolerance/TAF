import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createElement as h, runView } from '@lowtolerance/taf';
import { createHub } from '@lowtolerance/taf/interop';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { createPanels, panelTree } from '@lowtolerance/taf/ui/panels';
import friends from '../../examples/animation/app.js';

for (const mouse of [false,true]) {
  const cols = mouse ? 80 : 40;
  test(`delayed spectator update during a Friends visit from ${cols} columns`, async t => {
    const wire = new MemoryTransport({cells:true,cols,rows:16});
    const session = new TerminalSession(wire,{mouse});
    const topic = 'race.scores.v1';
    const hub = createHub({canSee:()=>true,canView:()=>true});
    const source = hub.open({user:'Lee',app:'race',grants:['presence','share'],publish:[topic]});
    const reader = hub.open({user:'Pat',app:'mail',grants:['watch','spectate'],subscribe:[topic]});
    const release = Promise.withResolvers();
    let offer, refresh;
    reader.subscribe(topic,event=>{ offer = event.view; });
    source.enter();
    const feed = source.shareView(topic,'Watch race');
    feed.update(['Lap 1']);
    await turn();
    const watch = reader.openView(offer.token,'pip',async () => {
      await release.promise;
      latest = watch.read();
      refresh();
    });
    let latest = watch.read();
    const scores = createPanels([{id:'scores',label:'Race'}]);
    const done = runApp(session,ui=>runView(ui,ctx=>{
      refresh = ctx.invalidate;
      scores.update('scores',{lines:latest.lines});
      return [
        h('input',{id:'reply',w:24,h:1,onActivate:()=>ui.push(friends)}),
        panelTree(scores.snapshot()[0],{y:2,w:ctx.cols,h:4}),
      ];
    },{onKey({key},ctx){ if (key.name==='escape') ctx.exit(); }}));
    t.after(async()=>{
      release.resolve();
      reader.close();
      source.close();
      session.close();
      await done.catch(()=>{});
    });
    // A busy host may yield between any two queued keys. Wait for the
    // observable transition, including focus changes that only move a cursor.
    async function read(expected, extra=()=>true) {
      const deadline = performance.now() + 5000;
      let text;
      do {
        await turn();
        for (const frame of wire.take()) {
          text = frame.ch.join('');
          if (text.includes('Toggle Finch')) assert.doesNotMatch(text,/Lap 2/);
          if (expected.test(text) && extra(frame)) return {...frame,text};
        }
      } while (performance.now() < deadline);
      assert.fail('Expected ' + expected + ' in ' + text);
    }
    const key = name => wire.send(name.length===1 ? {name:'char',ch:name} : {name});

    key('a');
    key('b');
    key('left');
    await read(/ab.*Lap 1/, frame => frame.cursor.x === 1);
    assert.equal(scores.plain(),'> Race\nLap 1');
    feed.update(['Lap 2']);
    await turn();
    key('enter');
    key('m');
    const child = await read(/Motion reduced/);
    assert.match(child.text,/2 of 3 online/);

    // A late refresh can invalidate the parent, but cannot draw over the child.
    release.resolve();
    await turn();
    assert.deepEqual(latest.lines,['Lap 2']);
    for (const frame of wire.take()) assert.doesNotMatch(frame.ch.join(''),/Lap 2/);
    if (mouse) {
      const index = child.text.indexOf('Toggle Finch');
      assert.ok(index >= 0);
      for (const action of ['press','release'])
        wire.send({kind:'pointer',action,revision:child.pointerRevision,button:0,deltaRows:0,
          col:index%child.cols,row:Math.floor(index/child.cols),ctrl:false,shift:false,alt:false});
    } else key('enter');
    await read(/1 of 3 online/);
    wire.resize(mouse ? 40 : 80,16);
    await read(/Finch +Offline/, frame => frame.cols !== cols);

    key('escape');
    const parent = await read(/ab.*Lap 2/);
    assert.equal(parent.cursor.visible,true);
    assert.equal(scores.plain({changesOnly:true}),'> Race\nLap 2');
    key('!');
    await read(/a!b/);
    assert.equal(scores.plain({changesOnly:true}),'');
    key('escape');
    await done;
    assert.equal(session.reading,false);
  });
}
