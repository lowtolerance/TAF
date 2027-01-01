import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,presentationTier,runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {VisionPanel} from '@lowtolerance/taf/ai/vision-ui';

const keys={backspace:'\x7f',enter:'\r',f3:'\x1b[13~',pagedown:'\x1b[6~',f10:'\x1b[21~',y:'y'};
const log=Array.from({length:8},(_,i)=>'Row '+(i+1)+' '+'data '.repeat(50)).join('\n');

for (const tier of ['ansi16','indexed256','truecolor','graphics','plain']) {
  for (const [cols,rows] of [[40,14],[80,25]]) {
    test('Lookout review on '+tier+' at '+cols+'x'+rows,async t=>{
      const plain=tier==='plain', cells=tier==='graphics';
      const profile=cells?'web':plain||tier==='ansi16'?'ansi':'modern';
      const caps=makeCaps(profile,tier==='indexed256'?{color:256}:{});
      const wire=new MemoryTransport({cols,rows,caps,cells});
      if (cells) wire.pixels={width:8,height:16};
      const host=createInvocation({tenant:'demo',app:'reader',user:'guest',generation:1});
      const terminal=new TerminalSession(wire,{plain});
      let calls=0,ui;
      const vision=createVision({identity:host.identity,enabled:true,provider:async function*(messages){
        calls++;
        assert.equal(JSON.parse(messages.at(-1).content).evidence.length,8);
        yield '{"answer":"Confirmed","refs":["L8"]}';
      }});
      const items=[{label:'Log',read:()=>({kind:'document',text:log})}];
      const running=runApp(terminal,view=>runView(ui=view,()=>h(VisionPanel,{session:vision,items}),{
        onKey({key},ctx){if(key.name==='f10')ctx.exit('exit');}
      }));
      running.catch(()=>{}); // A failed assertion can close a still-active view.
      t.after(()=>{terminal.close();host.dispose();});
      const bytes=[];
      async function step(name) {
        if (name) wire.send(cells ? name==='y'?{name:'char',ch:'y'}:{name} : caps.encode(keys[name]));
        for(let i=0;i<6;i++) await turn();
        for(const output of wire.take()){
          if (cells) assert.ok(!output.images?.length);
          else bytes.push(output);
        }
        const {fg,bg,ch}=ui.screen;
        assert.ok([...fg,...bg].every(n=>n>=-1 && n<16));
        return ch.join('');
      }
      await step();
      const c=ui.capabilities;
      assert.equal(c.plain?'plain':presentationTier(c,c.graphicsMode),tier);
      const first=await step('f3');
      assert.match(first,/Send reviewed text/);
      assert.doesNotMatch(first,/Row 8|Y Send/);
      await step('y');
      assert.equal(calls,0);
      wire.resize(cols+1,rows);
      await step();
      await step('y');
      assert.equal(calls,0);
      // With the review disarmed, the stray Y is ordinary draft text.
      await step('backspace');
      await step('enter');
      wire.resize(cols,rows);
      await step();
      let text=await step('f3');
      for(let i=0;i<10 && !text.includes('Y Send');i++) text=await step('pagedown');
      assert.match(text,/Y Send/);
      assert.match(await step('y'),/Confirmed/);
      assert.equal(calls,1);
      if (profile==='ansi') {
        const decoded=caps.decode(Buffer.concat(bytes));
        assert.match(decoded,/Row 8/);
        assert.doesNotMatch(decoded,/\x1b\[[\d;]*(?:38|48);[25];/);
      }
      wire.send(cells?{name:'f10'}:caps.encode(keys.f10));
      assert.equal(await running,'exit');
    });
  }
}
