import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView, runView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

const row = (s,y) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('');

test('marquee pauses, scrolls by cell, holds and resets without affecting neighboring cells or style', () => {
  let now=0;
  const view=createView({now:()=>now}), s=new Screen(8,2);
  const render=(value='abcdef')=>view.draw(s,h('text',{id:'long',x:1,w:4,h:1,fg:10,bg:2},value));
  s.fill(0,0,8,2,'.');
  render();
  assert.equal(row(s,0),'.abcd...');
  assert.equal(view.nextUpdateIn(),1000);
  now=1000; render();
  assert.equal(row(s,0),'.bcde...');
  now=1150; render();
  assert.equal(row(s,0),'.cdef...');
  assert.equal(s.get(1,0).fg,10);
  assert.equal(s.get(4,0).bg,2);
  now=2000; render();
  assert.equal(row(s,0),'.cdef...');
  now=2300; render();
  assert.equal(row(s,0),'.abcd...');
  now=3400; render('uvwxyz');
  assert.equal(row(s,0),'.uvwx...');
  view.draw(s,h('text',{w:5},'short'));
  assert.equal(view.nextUpdateIn(),undefined);
});

test('wide characters, clip and ellipsis do not overflow or schedule idle work', () => {
  let now=0;
  const s=new Screen(8,3), view=createView({now:()=>now});
  const tree=[h('text',{w:3},'A界BC'),h('status',{w:3,y:1,overflow:'ellipsis'},'abcdef'),
    h('text',{w:3,y:2,overflow:'clip'},'abcdef')];
  view.draw(s,tree);
  assert.equal(s.ch[1],'界');
  assert.equal(s.ch[2],'');
  now=1150; view.draw(s,tree);
  assert.equal(s.ch[0],' ');
  assert.equal(s.ch[1],'B');
  assert.equal(s.ch[2],'C');
  assert.equal(row(s,1),'ab…     ');
  assert.equal(row(s,2),'abc     ');
  view.draw(s,tree.slice(1));
  assert.equal(view.nextUpdateIn(),undefined);
});

test('focused list and table scroll values, not selection markers or headers', async () => {
  let now=0;
  const s=new Screen(12,5), view=createView({now:()=>now});
  const tree=[h('list',{id:'list',w:6,h:2,items:['abcdef','123456']}),
    h('table',{id:'table',y:2,h:3,w:6,columns:[{label:'Name',w:6}],rows:[['abcdefgh'],['12345678']]})];
  const render=()=>view.draw(s,tree);
  render();
  now=1150; render();
  assert.equal(row(s,0),'> cdef      ');
  assert.equal(row(s,1),'  1234      ');
  await view.dispatch({name:'down'});render();
  assert.equal(row(s,1),'> 1234      ');
  view.focus('table');render();
  now=2150;render();
  assert.equal(row(s,2),'Name        ');
  assert.equal(row(s,3),'bcdefg      ');
  assert.equal(row(s,4),'123456      ');
});

test('runView updates while idle and exits promptly on input without leaking a reader', async t => {
  const transport=new MemoryTransport({cells:true,capacity:64});
  const session=new TerminalSession(transport);
  t.after(()=>session.close());
  let renders=0;
  const done=runApp(session,ui=>runView(ui,()=>{renders++; return h('text',{w:3},'abcdef');},
    {onKey:(_,ctx)=>ctx.exit('ok')}));
  assert.equal(transport.take().at(-1).ch.slice(0,3).join(''),'abc');
  const end=Date.now()+3000;
  let frame;
  while (Date.now()<end && !frame) {
    await new Promise(r=>setTimeout(r,25));
    frame=transport.take().at(-1);
  }
  assert.equal(frame?.ch.slice(0,3).join(''),'bcd');
  assert.equal(renders,1);
  transport.send({name:'escape'});
  assert.equal(await done,'ok');
  assert.equal(session.reading,false);
});

test('marquee state is view-local, and width changes/unmount restart the pause', () => {
  let now=0;
  const a=createView({now:()=>now}), b=createView({now:()=>now});
  const first=new Screen(8,1), second=new Screen(8,1);
  const tree=w=>h('text',{id:'ticker',w},'abcdefgh');
  a.draw(first,tree(4));
  now=1150;
  a.draw(first,tree(4));
  b.draw(second,tree(4));
  assert.equal(row(first,0),'cdef    ');
  assert.equal(row(second,0),'abcd    ');
  a.draw(first,tree(5));
  assert.equal(row(first,0),'abcde   ');
  assert.equal(a.nextUpdateIn(),1000);
  a.draw(first,[]);
  assert.equal(a.nextUpdateIn(),undefined);
  now=3000;
  a.draw(first,tree(5));
  assert.equal(row(first,0),'abcde   ');
  assert.equal(a.nextUpdateIn(),1000);
});

test('multiline alignment uses sanitized cell widths and resets on the next draw', () => {
  const s = new Screen(6,3), view = createView();
  const render = value => view.draw(s,h('text',{id:'lines',w:6,align:'end'},value));
  render('A\x1b界\r\nB\rC\n😀');
  assert.deepEqual(s.ch.slice(0,6),[' ',' ','A','?','界','']);
  assert.equal(row(s,1),'   B?C');
  assert.equal(row(s,2),'    😀');
  s.clear();
  render('D');
  assert.equal(row(s,0),'     D');
  assert.equal(row(s,1),'      ');
  assert.equal(view.nextUpdateIn(),undefined);
});
