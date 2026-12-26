// Portable client and reference-app qualification. Run after npm run kit:setup.
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h, createView} from '@lowtolerance/taf';
import {createLocale} from '@lowtolerance/taf/locale';
import {parseLocalePack, pseudoLocalePack} from '@lowtolerance/taf/locale-packs';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {createMenuBar, createReader, createTreeView, DocumentView, kitCatalogs, MenuBar, SplitPane, TreeView}
  from '../packages/kit/index.js';
import workspace from '../packages/kit/example/workspace.js';

const sizes = [[40,14],[80,25],[132,43],[160,50],[240,80]];
const elapsed = start => +(performance.now()-start).toFixed(2);

async function settled(session) {
  for (let n=0;n<128 && (!session.reading || session.queue.length);n++) await turn();
  assert.ok(session.reading && !session.queue.length,'Input did not drain');
}

test('100k-line kit Reader searches, persists and reflows a late logical bookmark', t => {
  // The match is on a continuation row at 40 columns and the first row at 80.
  const prefix = 'Archive preview with notes for the crew. ';
  function* fixture() {
    for (let n=0;n<100_000;n++) {
      const text = n===99900 ? prefix+'Event 99900 Café bookmark' : 'Event '+n+' Café ok';
      yield {id:'line-'+n,text};
    }
  }
  global.gc?.();
  const before = process.memoryUsage();
  const started = performance.now();
  const reader = createReader(fixture());
  const loadMs = elapsed(started);
  global.gc?.();
  const after = process.memoryUsage();
  const search = performance.now();
  const match = reader.find('bookmark');
  const searchMs = elapsed(search);
  assert.deepEqual(match,{id:'line-99900',offset:prefix.length+17});
  const saved = JSON.parse(JSON.stringify(reader.anchor));
  assert.equal(reader.find('missing'),undefined);
  reader.restore({id:'line-0',offset:0});
  reader.restore(saved);
  const view = createView({pointer:false}), paintMs = {};
  t.after(()=>view.dispose());
  for (const encoding of ['cp437','utf8']) for (const [w,rows] of sizes) {
    const screen = new Screen(w,rows);
    const start = performance.now();
    view.draw(screen,h(DocumentView,{id:'log',reader,w,h:rows,encoding,wrap:'word'}));
    paintMs[encoding+'-'+w+'x'+rows] = elapsed(start);
    assert.deepEqual(reader.anchor,saved);
    assert.equal(view.focused,'log');
    const page = screen.ch.join('');
    assert.ok(page.startsWith((w===40 ? '' : prefix)+'Event 99900 Café bookmark'));
    assert.ok(page.includes('Event '+(99900+rows-1)+' Café ok'));
    assert.equal((page.match(/Event /g) ?? []).length,rows);
    const [item] = view.describe();
    assert.equal((item.label.match(/Event /g) ?? []).length,rows);
    assert.ok(!item.label.includes('Event '+(99900+rows)));
  }
  t.diagnostic(JSON.stringify({node:process.version,os:process.platform,gc:Boolean(global.gc),
    loadMs,searchMs,heapDelta:after.heapUsed-before.heapUsed,rssDelta:after.rss-before.rss,paintMs}));
});

test('Spanish, expanded and fallback labels fit CP437 controls with keyboard-only navigation', async t => {
  const source = JSON.stringify({...kitCatalogs.en,'ui.mail':'Mail','ui.tree':'Inbox','ui.read':'Read','ui.open':'Open','ui.alert':'Notify'});
  const en = parseLocalePack(source,{locale:'en'});
  const es = parseLocalePack(JSON.stringify({...kitCatalogs.es,'ui.mail':'Correo','ui.tree':'Buzón','ui.read':'Leer','ui.open':'Abrir',
    'ui.alert':'Avisar'}),{locale:'es',base:en});
  const catalogs = {en,es,'en-XA':pseudoLocalePack(source)};
  const timeZone = 'America/New_York', instant = new Date('2026-07-01T02:30Z');
  const caps = makeCaps('ansi');
  for (const [language,pack] of [['es-MX',es],['en-XA',catalogs['en-XA']],['fr-CA',en]]) {
    const locale = createLocale({locale:language,catalogs,timeZone});
    const {text,date} = locale;
    const local = new Intl.DateTimeFormat(language,{timeZone,dateStyle:'medium',timeStyle:'short'});
    assert.equal(date(instant),local.format(instant));
    assert.notEqual(date(instant),createLocale({locale:language,timeZone:'UTC'}).date(instant));
    for (const [id,label] of Object.entries(pack)) {
      assert.equal(caps.decode(caps.encode(label)),label,id);
      if (!label.includes('{')) assert.equal(text(id),label);
    }
    const tree = createTreeView([{id:'root',label:text('ui.mail'),children:()=>[{id:'child',label:text('ui.tree')}]}]);
    let opened = 0, size = 18;
    const commands = createCommands([{id:'ui.open',label:text('ui.open'),run(){ opened++; }}]);
    const bar = createMenuBar([{label:text('ui.mail'),commands}]);
    const reader = createReader('Café\nRésumé');
    reader.find('Café');
    const view = createView({pointer:false,initialFocus:'tree',onKey:bar.onKey});
    t.after(()=>view.dispose());
    let w = 40, rows = 14;
    function draw() {
      const screen = new Screen(w,rows);
      view.draw(screen,h('column',{language},
        h(MenuBar,{id:'bar',bar,locale}),
        h(SplitPane,{id:'split',locale,size,w,h:rows-2,onResize:n=>{ size=n; },children:[
          h(TreeView,{id:'tree',tree,locale}),bounds=>h(DocumentView,{id:'doc',reader,locale,...bounds,encoding:'cp437'}),
        ]}),
        h('row',null,h('checkbox',{id:'notify',label:text('ui.alert')}),h('button',{id:'read'},text('ui.read')))));
      return caps.decode(caps.encode(screen.ch.join('')));
    }
    async function key(name) { await view.dispatch({name}); return draw(); }
    draw();
    assert.ok(renderPlain(view.describe()).includes(pack['kit.collapsed']));
    await key('right');
    assert.ok(renderPlain(view.describe()).includes(pack['kit.expanded']));
    await key('right');
    for ([w,rows] of sizes) {
      const output = draw();
      assert.equal(view.focused,'tree');
      assert.equal(tree.selected.id,'child');
      for (const id of ['ui.mail','ui.tree','ui.alert','ui.read']) assert.ok(output.includes(pack[id]),pack[id]);
      assert.ok(output.includes('Résumé'));
      const plain = renderPlain(view.describe());
      assert.ok(plain.includes(text('kit.selection',{label:pack['kit.tree'],level:2,state:pack['kit.leaf']})));
      for (const id of ['ui.tree','kit.document','kit.match','kit.menu']) assert.ok(plain.includes(pack[id]),id);
      const menu = await key('f10');
      for (const id of ['ui.open','kit.back']) assert.ok(menu.includes(pack[id]),id);
      const dialog = renderPlain(view.describe());
      assert.ok(dialog.includes(pack['kit.menuHint']));
      assert.ok(!dialog.includes('Résumé'));
      await key('escape');
      assert.equal(view.focused,'tree');
    }
    reader.follow(true);
    draw();
    assert.ok(renderPlain(view.describe()).includes(pack['kit.following']));
    assert.ok((await key('f10')).includes(pack['kit.menuHint']));
    await key('enter');
    assert.equal(opened,1);
    assert.equal(view.focused,'tree');
    await key('tab');
    assert.equal(view.focused,'split');
    await key('right');
    assert.equal(size,19);
    assert.ok(renderPlain(view.describe()).includes(text('kit.columns',{label:pack['kit.divider'],size})));
  }
});

test('reduced-motion drafts, focus and modal scope agree across cells, bytes and plain output', async t => {
  // Match on the same representable input. Compare logical cells before the
  // transport maps glyphs and colors to the caller's terminal profile.
  const expected = [];
  for (const [profile,mode] of [['web','cells'],['modern','bytes'],['ansi','bytes'],
    ['modern','plain'],['ansi','plain']]) {
    const cells = mode==='cells', plain = mode==='plain', caps = makeCaps(profile);
    const wire = new MemoryTransport({cols:40,rows:14,caps,cells});
    let items, step = 0;
    const session = new TerminalSession(wire,{plain,mouse:false,onSemantics:value=>{ items=value; }});
    const done = runApp(session,ui=>workspace(ui,{mode:'reduced'}));
    t.after(async()=>{ session.close(); await done.catch(()=>{}); });
    const send = (name,bytes) => wire.send(cells ? {name} : caps.encode(bytes));
    function type(text) {
      if (cells) for (const ch of text) wire.send({name:'char',ch});
      else wire.send(caps.encode(text));
    }
    async function check(modal=false) {
      await settled(session);
      if (plain) wire.send(caps.encode('\x0c')); // Request the full current page.
      const outputs = wire.take();
      const {screen} = session;
      const snapshot = {frame:screen.snapshot(),cursor:{...screen.cursor},items};
      if (cells) {
        assert.deepEqual(outputs.at(-1),{...snapshot.frame,cursor:snapshot.cursor});
        expected.push(snapshot);
      } else {
        assert.deepEqual(snapshot,expected[step],profile+' '+mode+' at step '+step);
        const page = caps.decode(Buffer.concat(outputs));
        if (plain) {
          assert.doesNotMatch(page,/\x1b|Café|movie house/);
          assert.match(page,modal ? /Esc Back to draft/ : /Notes for Dune Fence/);
        } else assert.ok(page.length>0);
      }
      step++;
      const focused = items.filter(item=>item.focused);
      assert.deepEqual(focused.map(item=>item.role),[modal ? 'button' : 'editor']);
      assert.equal(items.some(item=>item.modal),modal);
      assert.doesNotMatch(JSON.stringify(items),/Café/);
      if (modal) {
        assert.ok(!items.some(item=>item.role==='editor'));
      } else {
        assert.equal(screen.cursor.visible,true);
        assert.match(screen.ch.join(''),/Still/);
      }
    }
    await check();
    type('CaféX');
    send('left','\x1b[D');
    for (const [cols,rows] of sizes) {
      wire.resize(cols,rows);
      await check();
      const {x,y} = session.screen.cursor;
      assert.equal(session.screen.get(x,y).ch,'X');
    }
    send('f2','\x1bOQ');
    await check(true);
    for (const [cols,rows] of sizes.toReversed()) {
      wire.resize(cols,rows);
      await check(true);
    }
    send('f2','\x1bOQ');
    type('!');
    await check();
    assert.match(session.screen.ch.join(''),/Café!X/);
    assert.equal(step,expected.length);
    send('escape','\x1b');
    await done;
    assert.equal(session.reading,false);
  }
});

test('cell pointer revisions reject stale toolbar clicks and re-target each resized divider', async t => {
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire,{mouse:true});
  const done = runApp(session,ui=>workspace(ui,{mode:'off'}));
  t.after(async()=>{ session.close(); await done.catch(()=>{}); });
  let frame;
  async function read() {
    await settled(session);
    frame = wire.take().at(-1) ?? frame;
    return frame.ch.join('');
  }
  function point(label) {
    const index = frame.ch.join('').indexOf(label);
    assert.ok(index>=0,label);
    return {col:index%frame.cols,row:Math.floor(index/frame.cols)};
  }
  async function gesture(from,to=from,revision=frame.pointerRevision) {
    for (const [action,position] of [['press',from],['release',to]]) {
      wire.send({kind:'pointer',action,...position,revision,button:0,deltaRows:0,shift:false,alt:false,ctrl:false});
    }
    return read();
  }
  await read();
  let record = 1;
  for (const [cols,rows] of sizes) {
    const stale = frame.pointerRevision;
    wire.resize(cols,rows);
    await read();
    assert.notEqual(frame.pointerRevision,stale);
    const next = point('F3 Next');
    assert.ok((await gesture(next,next,stale)).includes(record+' of 3'));
    if (cols>=80) {
      const divider = point('╬');
      await gesture(divider,{...divider,col:divider.col+3});
      assert.equal(point('╬').col,divider.col+3);
    }
    assert.match(await gesture(point('F2 Proof')),/Esc Back to draft/);
    assert.match(await gesture(next),/Esc Back to draft/);
    assert.ok((await gesture(point('Esc Back to draft'))).includes(record+' of 3'));
    record = record%3+1;
    assert.ok((await gesture(point('F3 Next'))).includes(record+' of 3'));
  }
  wire.send({name:'escape'});
  await done;
});
