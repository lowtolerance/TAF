import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {presentationTier} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createInvocation} from '@lowtolerance/taf/host';
import {runBoard} from '@lowtolerance/taf/ai/board-ui';

const keys={enter:'\r',f3:'\x1b[13~',pagedown:'\x1b[6~'};
const item={id:'ferry',kind:'event',title:'Ferry',summary:'Sails at 09:00. Cost $5.'};

for (const tier of ['ansi16','indexed256','truecolor','graphics','plain']) {
  for (const [cols,rows] of [[40,14],[80,25]]) {
    for (const valid of [true,false]) {
      test('R2 Daybreak '+(valid?'original first':'reject noon')+' on '+tier+' '+cols+'x'+rows,async t=>{
        const cells=tier==='graphics',plain=tier==='plain';
        const profile=cells?'web':plain||tier==='ansi16'?'ansi':'modern';
        const caps=makeCaps(profile,tier==='indexed256'?{color:256}:{});
        const wire=new MemoryTransport({cols,rows,caps,cells});
        if (cells) wire.pixels={width:8,height:16};
        const host=createInvocation({tenant:'bay',app:'board',user:'guest',generation:1});
        const terminal=new TerminalSession(wire,{plain});
        let ui,calls=0;
        const running=runApp(terminal,view=>runBoard(ui=view,{
          identity:host.identity,items:[item],authorize:()=>true,enabled:true,allowQuestionText:true,
          async *provider(){
            calls++;
            yield JSON.stringify({answer:valid?'Plan for 09:00.':'Plan for noon.',refs:['S1']});
          }
        }));
        running.catch(()=>{});
        t.after(()=>{terminal.close();host.dispose();});
        const bytes=[];
        async function step(key) {
          if (key) wire.send(cells ? key.length===1?{name:'char',ch:key}:{name:key} : caps.encode(keys[key]??key));
          for (let i=0;i<8;i++) await turn();
          for (const output of wire.take()) {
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
        for (const key of '?ferry') await step(key);
        assert.ok((await step('enter')).includes(item.summary));
        let review=await step('f3');
        for(let i=0;i<4 && !review.includes('Y Send');i++) review=await step('pagedown');
        assert.match(review,/Y Send/);
        assert.equal(calls,0);
        const answer=await step('y');
        assert.equal(calls,1);
        assert.ok(answer.includes(item.summary));
        if (valid) {
          assert.match(answer,/Plan for 09:00/);
          assert.ok(answer.indexOf(item.summary)<answer.indexOf('AI answer / S1'));
        } else {
          assert.match(answer,/Model unavailable/);
          assert.doesNotMatch(answer,/noon|AI answer/);
        }
        assert.match(await step('1'),/SOURCE S1/);
        if (profile==='ansi') {
          const decoded=caps.decode(Buffer.concat(bytes));
          assert.match(decoded,/09:00/);
          assert.doesNotMatch(decoded,/noon|\x1b\[[\d;]*(?:38|48);[25];/);
        }
        wire.send(cells?{name:'enter'}:caps.encode(keys.enter));
        assert.equal(await running,item.id);
      });
    }
  }
}
