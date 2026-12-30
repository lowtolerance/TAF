import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h,createView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';

test('menu activation, pointer and shortcuts use the same revocable actions',async()=>{
  const log = [];
  let granted = true;
  const commands = createCommands([
    {id:'mail.read',key:'r',label:'Read',enabled:()=>granted,run(){log.push('read');}},
    {id:'mail.reply',key:'p',label:'Reply',run(){log.push('reply');}},
  ]);
  const view = createView({pointer:true,onKey:async e=>{await commands.dispatch(e.key);}});
  const screen = new Screen(24,6);
  const render = ()=>view.draw(screen,h(CommandMenu,{id:'actions',commands,accessibleLabel:'Mail'}));
  const click = action=>view.dispatchPointer({kind:'pointer',action,col:1,row:1,
    revision:view.revision,button:0,deltaRows:0,shift:false,alt:false,ctrl:false});
  render();
  assert.match(renderPlain(view.describe()),/Mail \[R\] Read/);
  await view.dispatch({name:'enter'});
  await click('press');
  await click('release');
  await view.dispatch({name:'char',ch:'p'});
  await view.dispatch({name:'up'});
  granted = false;
  await view.dispatch({name:'enter'});
  assert.deepEqual(log,['read','reply','reply']);
  assert.deepEqual(commandHints(commands),['[P] Reply']);
  render();
  assert.doesNotMatch(renderPlain(view.describe()),/Read/);
});

test('editing gets first refusal, and an empty command set is a static message',async()=>{
  let runs = 0;
  const ctl = new AbortController();
  const commands = createCommands([{id:'app.exit',label:'Quit',key:'q',run(){runs++;}}],
    {signal:ctl.signal});
  const view = createView({onKey:async e=>{await commands.dispatch(e.key);}});
  const screen = new Screen(30,6);
  const render = ()=>view.draw(screen,h('column',null,
    h('input',{id:'draft'}),h(CommandMenu,{id:'menu',commands,empty:'Closed'})));
  render();
  await view.dispatch({name:'char',ch:'q'});
  assert.equal(view.describe()[0].value,'q');
  assert.equal(runs,0);
  ctl.abort();
  render();
  assert.equal(view.focus('menu'),false);
  assert.match(renderPlain(view.describe()),/status Closed/);
});
