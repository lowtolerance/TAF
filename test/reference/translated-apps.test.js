import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,createView} from '@lowtolerance/taf';
import {parseLocalePack} from '@lowtolerance/taf/locale-packs';
import {runApp} from '@lowtolerance/taf/runtime';
import {Disconnected,TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createReader} from '@lowtolerance/taf/ui/semantics';
import reader from '../../examples/reader/app.js';
import workbench,{Workbench} from '../../examples/workbench/app.js';

test('both Spanish packs match their English keys and placeholders and survive CP437',()=>{
  const caps = makeCaps('ansi');
  for (const app of ['reader','workbench']) {
    const read = locale => readFileSync(new URL('../../examples/'+app+'/locales/'+locale+'.json',import.meta.url));
    const base = parseLocalePack(read('en'),{locale:'en'});
    const spanish = parseLocalePack(read('es'),{locale:'es',base});
    for (const value of Object.values(spanish)) assert.equal(caps.decode(caps.encode(value)),value);
  }
});

test('translated timer keeps its identity and focus without announcing every tick',async t=>{
  let now = 0, tick;
  const clock = {now:()=>now,setInterval(fn){ tick = fn; return fn; },clearInterval(){ tick = undefined; }};
  const screen = new Screen(40,14), view = createView(), announce = createReader();
  t.after(()=>view.dispose());
  function draw(locale='es-MX') {
    screen.clear();
    view.draw(screen,h(Workbench,{cols:40,rows:14,clock,locale,exit(){}}));
    const items = view.describe();
    return {control:items.find(item=>item.focused),speech:announce(items).announcement};
  }
  const first = draw();
  assert.equal(first.control.label,'Iniciar Diseño');
  assert.equal(first.control.language,'es');
  assert.equal(view.focused,'Design-run');
  await view.dispatch({name:'enter'});
  assert.match(draw().speech,/Pausar Diseño.*En marcha/);
  now = 5000;
  tick();
  assert.equal(draw().speech,'');
  assert.match(screen.ch.join(''),/Diseño +00:00:05/);
  await view.dispatch({name:'char',ch:'r'});
  const fallback = draw('fr-CA');
  assert.equal(fallback.control.language,'en');
  assert.equal(fallback.control.label,'Pause Design');
  assert.equal(view.focused,'Design-run');
  assert.match(screen.ch.join(''),/Build +00:00:00.*Design +00:00:05/);
});

function visit(t,app,cols,rows,{cells=false,plain=false}={}) {
  const caps = makeCaps('ansi');
  const wire = new MemoryTransport({caps,cells,cols,rows});
  let items,frame;
  const session = new TerminalSession(wire,{mouse:cells,onSemantics:value=>{ items = value; }});
  const done = runApp(session,app,{locale:'es-ES',plain});
  t.after(async()=>{
    session.close();
    try { await done; } catch (error) { if (!(error instanceof Disconnected)) throw error; }
  });
  async function read() {
    for (let i=0;i<64;i++) {
      await turn();
      if (!session.reading || session.queue.length) continue;
      const output = wire.take();
      if (cells) frame = output.at(-1);
      assert.ok(items.length && items.every(item=>item.language==='es'));
      return {text:session.screen.ch.join(''),items,bytes:cells ? undefined : Buffer.concat(output)};
    }
    assert.fail('App did not return to input');
  }
  function key(ch) {
    wire.send(cells ? {name:'char',ch} : caps.encode(ch));
    return read();
  }
  function click(label) {
    const index = frame.ch.join('').indexOf(label);
    assert.ok(index>=0,label);
    for (const action of ['press','release']) wire.send({kind:'pointer',action,button:0,deltaRows:0,
      col:index%cols,row:Math.floor(index/cols),revision:frame.pointerRevision,alt:false,ctrl:false,shift:false});
    return read();
  }
  return {read,key,click,caps,quit(){ session.post({name:'escape'}); return done; }};
}

test('Spanish Workbench fits all actions at 40x14 with a keyboard or pointer',async t=>{
  for (const cells of [false,true]) {
    const app = visit(t,workbench,40,14,{cells,plain:!cells});
    const first = await app.read();
    if (!cells) {
      assert.ok(first.bytes.includes(app.caps.encode('Diseño')));
      assert.doesNotMatch(first.text,/╔/);
    }
    const updated = await (cells ? app.click('+ Revisión') : app.key('a'));
    assert.match(updated.text,/Revisión +00:00:00 \[ Iniciar \] \[ Cero \]/);
    assert.match(updated.text,/Intro elegir/);
    assert.ok(updated.items.some(item=>item.label==='Reiniciar Revisión'));
    await app.quit();
  }
});

test('Spanish Reader has plain shortcuts, live post titles and a 32x12 pointer menu',async t=>{
  const plain = visit(t,reader,32,12,{plain:true});
  const first = await plain.read();
  assert.ok(first.bytes.includes(plain.caps.encode('sábado')));
  assert.doesNotMatch(first.text,/Tablón de anuncios|---/);
  assert.match(first.text,/\[N\] Siguiente anuncio.*\[P\] Cambiar modo de texto.*\[Q\] Salir/);
  assert.equal(first.items.find(item=>item.role==='status').label,'1 / 3   Intercambio de fotos');
  assert.match((await plain.key('n')).text,/Cosecha de manzanas/);
  assert.match((await plain.key('p')).text,/Tablón de anuncios.*Cosecha de manzanas/);
  assert.equal(await plain.quit(),1);

  const menu = visit(t,reader,32,12,{cells:true});
  const {items} = await menu.read();
  const control = items.find(item=>item.focused);
  assert.equal(control.label,'Acciones');
  assert.match(control.description,/Pulsa N/);
  const status = (await menu.click('Siguiente anuncio')).items.find(item=>item.role==='status');
  assert.equal(status.description,'2 / 3   Cosecha de manzanas');
  assert.equal(await menu.quit(),1);
});
