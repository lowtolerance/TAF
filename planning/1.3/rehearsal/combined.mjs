// Copied into a temporary package by build.mjs. This intentionally imports
// APIs that do not all exist on the foundations branch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,createView,Timeline} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu} from '@lowtolerance/taf/ui/command-menu';
import {createReveal} from '@lowtolerance/taf/ui/effects';
import {composeTransition} from '@lowtolerance/taf/ui/transition';
import {createHub} from '@lowtolerance/taf/interop';
import {desktopCatalog} from './planning/1.3/desktop/apps.js';

test('the reader CLI and desktop host agree on inventory, but launch still rechecks authorization',()=>{
  let granted = true;
  const catalog = desktopCatalog(undefined,()=>granted,()=>{});
  const apps = catalog.discover().map(entry=>entry.id).sort();
  assert.deepEqual(apps,['nightline.bulletin','nightline.tally']);
  for (const id of apps) {
    const descriptor = 'planning/1.3/desktop/catalog/'+id.split('.')[1]+'.json';
    const result = execFileSync(process.execPath,['src/dev/cli.js','check',descriptor],{encoding:'utf8'});
    assert.ok(result.includes(id+'@1.0.0'));
  }
  granted = false;
  assert.deepEqual(catalog.discover(),[]);
  let launched = false;
  assert.throws(()=>catalog.launch(apps[1],()=>{launched=true;}));
  assert.equal(launched,false);
});

const accent = 'e\u0301', joined = '👩‍💻';
for (const encoding of ['utf8','cp437']) {
  const textProfile = {encoding,width:'grapheme'};
  const cells = encoding==='utf8' ? [accent,joined,''] : ['é','?'];
  test(encoding+' keeps whole clusters through a vertical replacement and a full clear',()=>{
    const view = createView();
    const screen = new Screen(8,2);
    const before = screen.snapshot();
    view.draw(screen,h('input',{y:1,h:1,textProfile,defaultValue:accent+joined}));
    assert.equal(screen.cursor.x,cells.length);
    const after = screen.snapshot();
    screen.clear();
    assert.ok(screen.ch.every(c=>c===' '));
    const halfway = composeTransition(before,after,0.5,{transition:'slideDown'});
    assert.deepEqual(halfway.ch.slice(0,cells.length),cells);
    assert.deepEqual(halfway.ch.slice(8),before.ch.slice(0,8));
    view.motion.dispose();
  });

  test(encoding+' preserves a reply during a live reveal and checks command authority at activation', async t=>{
    const topic = 'arena.watch.v1';
    let allow = true, now = 0, offer, live;
    const hub = createHub({canSee:()=>true,canView:()=>allow,now:()=>now});
    const arena = hub.open({user:'Lee',app:'arena',grants:['presence','share'],publish:[topic]});
    const mail = hub.open({user:'Pat',app:'mail',grants:['watch','spectate'],subscribe:[topic]});
    const view = createView({now:()=>now,onKey:event=>commands.dispatch(event.key)});
    t.after(()=>{view.motion.dispose(); mail.close(); arena.close();});
    mail.subscribe(topic,e=>{offer=e.view;});
    arena.enter();
    const feed = arena.shareView(topic,'Race started');
    feed.update(['Lap 1','North']);
    await turn();
    assert.ok(offer);
    const commands = createCommands([{id:'mail.watch',key:'p',label:'Watch',
      enabled:()=>allow,run:()=>{live=mail.openView(offer.token,'pip');}}]);
    const spec = createReveal({id:'enter',targets:['pip'],transition:'wipeDown',durationMs:200},view.motion);
    const screen = new Screen(32,5);
    function render() {
      screen.clear();
      const snapshot = live?.read();
      view.draw(screen,[
        h('input',{id:'reply',h:1,textProfile,defaultValue:accent+joined}),
        h(CommandMenu,{id:'watch',commands,y:1,h:1}),
        snapshot && h(Timeline,{spec},h('text',{id:'pip',y:2,h:2},snapshot.lines.join('\n'))),
      ]);
    }
    render();
    await view.dispatch({name:'char',ch:'p'});
    render();
    assert.equal(live,undefined);
    assert.deepEqual(screen.ch.slice(0,cells.length+1),[...cells,'p']);
    assert.ok(view.focus('watch'));
    allow=false;
    await view.dispatch({name:'enter'});
    assert.equal(live,undefined);
    allow=true;
    await view.dispatch({name:'enter'});
    assert.equal(live.read().mode,'pip');
    assert.ok(view.focus('reply'));
    render();
    assert.doesNotMatch(screen.ch.join(''),/Lap/);
    now=100;
    feed.update(['Lap 2','South']);
    render();
    assert.match(screen.ch.join(''),/Lap 2/);
    assert.doesNotMatch(screen.ch.join(''),/South/);
    assert.equal(screen.cursor.x,cells.length+1);
    allow=false;
    hub.sweep();
    now=250;
    render();
    assert.doesNotMatch(screen.ch.join(''),/Lap|South/);
    assert.equal(view.motion.get('enter'),undefined);
    assert.equal(view.describe()[0].value,accent+joined+'p');
  });
}
