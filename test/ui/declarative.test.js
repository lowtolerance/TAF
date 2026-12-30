import assert from 'node:assert/strict';
import test from 'node:test';
import {createView,createElement as h,createScrollReader,ScrollView,RichText,Dialog,CommandBar} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {Screen,BOLD,REVERSE} from '@lowtolerance/taf/term/screen';
import {captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import dispatch from '../../examples/dispatch/app.js';
import {referenceProject} from '../../examples/studio/project.js';

test('rich runs retain style after CP437 substitution, wrap and control filtering',()=>{
  const screen=new Screen(8,3), view=createView();
  const paint=(children,format='plain')=>{
    screen.clear();
    view.draw(screen,h(RichText,{w:8,h:3,encoding:'cp437',format},children));
    assert.doesNotMatch(screen.ch.join('')+renderPlain(view.describe()),/[\x1b\x07]/);
  };
  paint(['👩‍💻',{text:'x',fg:10},'\x1b]0;bad\x07']);
  assert.equal(screen.get(1,0).fg,10);
  paint('**bold**\n\x60code\x60','markdown');
  assert.equal(screen.get(0,0).at,BOLD);
  assert.equal(screen.get(0,1).at,REVERSE);
  paint('\x1b[31mred\x1b[0m!\x1b[2J','ansi');
  assert.equal(screen.get(0,0).fg,1);
  assert.equal(screen.get(3,0).fg,-1);
  assert.match(renderPlain(view.describe()),/red!/);
  assert.throws(()=>paint('x'.repeat(8193)));
  view.dispose();
});

test('allocated scroll area supports horizontal clipping, vertical drag, bookmarks and follow',async()=>{
  const reader=createScrollReader('界12345\nb\nc\nd'), screen=new Screen(5,2), view=createView({pointer:true});
  const draw=()=>view.draw(screen,h(ScrollView,{id:'r',reader,grow:1,scrollbar:true,contentWidth:8}));
  draw();
  assert.equal(screen.get(4,0).ch,'#');
  await view.dispatch({name:'right'}); draw();
  assert.equal(screen.ch.slice(0,4).join(''),' 123');
  await view.dispatch({name:'left'}); draw();
  const send=(action,row)=>view.dispatchPointer({kind:'pointer',action,button:0,deltaRows:0,
    col:1,row,revision:view.revision,shift:false,alt:false,ctrl:false});
  await send('press',1); await send('move',0); await send('release',0); draw();
  assert.equal(reader.anchor.id,'line-2');
  await view.dispatch({name:'end'}); draw();
  reader.append({id:'last',text:'end'}); draw();
  assert.equal(screen.ch.slice(5,8).join(''),'end');
  await view.dispatch({name:'up'}); draw();
  assert.equal(reader.following,false);
  const anchor=reader.anchor;
  screen.resize(9,3); draw();
  assert.deepEqual(reader.anchor,anchor);
  view.dispose();
});

test('Dialog owns input and restores focus. CommandBar checks authorization at invocation',async()=>{
  let open=false, calls=0, allowed=true;
  const commands=createCommands([{id:'app.send',key:'s',label:'Send',enabled:()=>allowed,run(){calls++;}}]);
  const screen=new Screen(40,10), view=createView({onKey:({key})=>commands.dispatch(key)});
  const draw=()=>view.draw(screen,h('layer',{w:40,h:10},
    h(CommandBar,{id:'cmd',w:40,commands,onMore(){}}),
    h(Dialog,{id:'dialog',open,title:'Details',w:24,h:5,onDismiss(){open=false;}},
      h('button',{id:'ok'},'OK'))));
  draw();
  assert.equal(view.focused,'cmd/app.send');
  open=true; draw();
  assert.equal(view.focused,'ok');
  assert.doesNotMatch(renderPlain(view.describe()),/Send/);
  await view.dispatch({name:'char',ch:'s'});
  assert.equal(calls,0);
  await view.dispatch({name:'escape'}); draw();
  assert.equal(view.focused,'cmd/app.send');
  allowed=false;
  await view.dispatch({name:'enter'});
  assert.equal(calls,0);
  view.dispose();
});

test('Studio dispatch sample runs in both profiles with overflow, modal and live follow',async()=>{
  const sample=referenceProject(4);
  assert.match(sample.read().text,/ScrollView/);
  await sample.test();
  for (const profile of ['ansi','web']) {
    const capture=async keys=>{
      const result=await captureApp(dispatch,{profile,cols:36,rows:9,inspect:true,reducedMotion:true,
        steps:keys.map(key=>({key}))});
      assertCleanCapture(result);
      assertAccessible(result);
      return result.text;
    };
    assert.match(await capture(['tab','enter']),/Add report/);
    assert.match(await capture(['h']),/Close/);
    assert.match(await capture(['h','escape','l','a']),/049  Ferry/);
  }
});
