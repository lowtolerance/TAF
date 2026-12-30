import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h, runView, useContainerSize} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

test('resize bursts preserve editor order, caret and modal focus across byte and cell paths', async () => {
  const sizes = [[40,14],[80,25],[132,43],[160,50],[240,80]];
  const input = 'Café012345abcdef'.repeat(8);
  let reference;
  for (const profile of ['web','ansi','modern']) {
    const cells = profile==='web', caps = makeCaps(profile);
    const wire = new MemoryTransport({cells,caps,capacity:64});
    const session = new TerminalSession(wire,{diagnostics:true});
    let ctx, modal=false, size, seen='', resizes=0;
    function Draft() {
      size = useContainerSize();
      return h('editor',{id:'draft',grow:1,autoFocus:true,onChange:({value})=>{
        assert.equal(value,input.slice(0,seen.length+1));
        seen=value;
      }});
    }
    const done = runApp(session,ui=>runView(ui,current=>{
      ctx=current;
      return [
        h('stack',{direction:'row',responsive:{compact:{direction:'column'}}},
          h('text',{w:12,h:1},'Draft'),
          h('container',{grow:1},h(Draft))),
        modal && h('box',{id:'dialog',modal:true,w:20,h:5,center:true},
          h('button',{id:'resume',onActivate:()=>{modal=false;}},'Resume')),
      ];
    },{coalesceFrames:true,maxKeysPerTurn:8,onResize(){ resizes++; },
      onKey({key}) { if (key.name==='f2') modal=true; }}));
    let failure;
    done.catch(error=>{failure=error;});
    const send = (key,bytes) => wire.send(cells ? key : caps.encode(bytes));
    async function settle() {
      for (let n=0;n<128;n++) {
        await turn();
        if (failure) throw failure;
        if (session.reading && !session.queue.length) { wire.take(); return; }
      }
      throw Error('Editor did not settle');
    }
    try {
      for (let wave=0;wave<8;wave++) {
        // Queue a whole wave synchronously so dispatch has to yield mid-edit.
        for (const ch of input.slice(wave*16,wave*16+16)) {
          send({name:'char',ch},ch);
          wire.resize(...sizes[wave%sizes.length]);
        }
        send({name:'f2'},'\x1bOQ');
        wire.resize(...sizes[(wave+1)%sizes.length]);
        await settle();
        assert.equal(ctx.focused,'resume');
        assert.equal(seen,input.slice(0,(wave+1)*16));
        send({name:'enter'},'\r');
        wire.resize(...sizes[wave%sizes.length]);
        await settle();
        assert.equal(ctx.focused,'draft');
        assert.equal(size.cols,wire.cols-(wire.cols<80 ? 0:12));
        assert.ok(session.screen.cursor.visible);
      }
      assert.equal(resizes,8*18);
      assert.equal(session.diagnostics.overflows,0);
      assert.ok(session.diagnostics.queueHighWater>=32);
      const result = {frame:session.screen.snapshot(),cursor:session.screen.cursor};
      reference ??= result;
      assert.deepEqual(result,reference);
      ctx.exit();
      await done;
    } finally {
      session.close();
      await done.catch(()=>{});
    }
  }
});
