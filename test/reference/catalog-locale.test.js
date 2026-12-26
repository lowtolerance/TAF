import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createLocale} from '@lowtolerance/taf/locale';
import {parseLocalePack} from '@lowtolerance/taf/locale-packs';
import {parseManifest} from '@lowtolerance/taf/manifest';
import {runApp} from '@lowtolerance/taf/runtime';
import {Disconnected,TerminalSession} from '@lowtolerance/taf/session';
import {createSettings} from '@lowtolerance/taf/settings';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import catalogDemo,{catalogApp} from '../../examples/catalog/app.js';

test('catalog packs agree on keys and placeholders and every message fits the CP437 repertoire',()=>{
  const load = tag=>readFileSync(new URL('../../examples/catalog/locales/'+tag+'.json',import.meta.url));
  const en = parseLocalePack(load('en'),{locale:'en'});
  const es = parseLocalePack(load('es'),{locale:'es',base:en});
  const caps = makeCaps('ansi');
  for (const pack of [en,es]) {
    for (const message of Object.values(pack)) {
      for (const text of typeof message === 'string' ? [message] : Object.values(message))
        assert.equal(caps.decode(caps.encode(text)),text);
    }
  }
  const locale = createLocale({locale:'es-MX',catalogs:{en,es}});
  assert.equal(locale.text('catalog.approved',{count:1}),'1 aplicación aprobada');
  assert.equal(locale.text('catalog.approved',{count:2}),'2 aplicaciones aprobadas');
  assert.match(locale.text('catalog.apps',{current:2,total:3}),/Aplicaciones +2 \/ 3/);
});

function visit(t,services={}, {cells=true,app=catalogDemo}={}) {
  const caps = makeCaps('ansi');
  const wire = new MemoryTransport({caps,cells,cols:40,rows:16,capacity:64});
  let items,frame;
  const session = new TerminalSession(wire,{mouse:cells,onSemantics:value=>{ items = value; }});
  const done = runApp(session,app,services);
  t.after(async()=>{
    session.close();
    try { await done; } catch (error) { if (!(error instanceof Disconnected)) throw error; }
  });
  async function read() {
    for (let i=0;i<64;i++) {
      await tick();
      if (!session.reading || session.queue.length) continue;
      const output = wire.take();
      if (cells) frame = output.at(-1);
      return {text:session.screen.ch.join(''),items,raw:cells ? undefined : caps.decode(Buffer.concat(output))};
    }
    assert.fail('Catalog did not return to input');
  }
  function key(name) {
    wire.send(cells ? name.length===1 ? {name:'char',ch:name} : {name}
      : caps.encode(({down:'\x1b[B',enter:'\r'})[name] ?? name));
    return read();
  }
  function click(label) {
    const i = frame.ch.join('').indexOf(label);
    assert.ok(i>=0,label);
    for (const action of ['press','release']) wire.send({kind:'pointer',action,button:0,deltaRows:0,
      col:i%frame.cols,row:Math.floor(i/frame.cols),revision:frame.pointerRevision,alt:false,ctrl:false,shift:false});
    return read();
  }
  return {read,key,click,quit(){ session.post({name:'escape'}); return done; }};
}

test('40x16 CP437 keyboard preserves Reader selection and language across a plain child visit',async t=>{
  const host = visit(t,{locale:'es-MX'},{cells:false});
  const first = await host.read();
  assert.match(first.raw,/Catálogo de aplicaciones/);
  assert.doesNotMatch(first.raw,/\x1b\[\?1000h/);
  assert.match((await host.key('down')).text,/> Tablón de anuncios.*example.reader/);
  assert.match((await host.key('L')).text,/> Community board.*example.reader/);
  const spanish = await host.key('l');
  assert.match(spanish.text,/> Tablón de anuncios.*example.reader.*L EN/);
  const list = spanish.items.find(item=>item.focused);
  assert.equal(list.language,'es');
  assert.equal(list.label,'2 aplicaciones aprobadas');
  assert.match((await host.key('p')).text,/Catálogo de aplicaciones  Texto.*example.reader/);
  const child = await host.key('enter');
  assert.match(child.text,/Intercambio de fotos.*\[N\] Siguiente anuncio/);
  assert.doesNotMatch(child.text,/Tablón de anuncios|---/);
  assert.match((await host.key('n')).text,/Cosecha de manzanas/);
  assert.match((await host.key('q')).text,/Texto.*> Tablón de anuncios.*example.reader/);
  await host.quit();
});

test('pointer language and layout choices survive reconnect without crossing users or tenants',async t=>{
  const preferences = createSettings();
  const scope = {tenant:'north',app:'example.catalog',user:'person-8',generation:1};
  function open(changes={}) {
    const call = createInvocation({...scope,...changes},{preferences});
    t.after(call.dispose);
    return visit(t,{catalogPreferences:call.services.preferences});
  }
  const first = open(), stale = open();
  await first.read();
  await stale.read();
  await first.key('down');
  assert.match((await first.click('L ES')).text,/> Tablón de anuncios.*example.reader/);
  assert.match((await first.click('P Texto')).text,/Texto.*> Tablón de anuncios.*example.reader/);
  await first.quit();
  assert.match((await stale.click('L ES')).text,/Cambio solo para esta visita/);
  assert.match((await stale.click('L EN')).text,/this visit only/);
  await stale.quit();
  assert.deepEqual(preferences.open(scope).read(),{schema:1,revision:2,data:{locale:'es',plain:true}});
  const next = open({generation:2});
  assert.match((await next.read()).text,/Catálogo de aplicaciones  Texto.*P Panel/);
  assert.match((await next.click('P Panel')).text,/╔.*Catálogo de aplicaciones.*P Texto/);
  await next.quit();
  assert.deepEqual(preferences.open(scope).read().data,{locale:'es',plain:false});
  for (const changes of [{user:'person-9'},{tenant:'south'}]) {
    const other = open(changes);
    assert.match((await other.read()).text,/╔.*APPLICATION CATALOG.*P Plain.*L ES/);
    await other.quit();
    assert.equal(preferences.open({...scope,...changes}).read().revision,0);
  }
});

test('a host language default follows each visit until the caller explicitly changes it',async t=>{
  const catalogPreferences = createSettings().open({app:'example.catalog',tenant:'local',user:'reader'});
  const first = visit(t,{locale:'es-ES',catalogPreferences});
  assert.match((await first.read()).text,/Catálogo/);
  await first.key('p');
  await first.quit();
  assert.deepEqual(catalogPreferences.read().data,{plain:true});
  const fallback = visit(t,{locale:'fr-CA',catalogPreferences});
  assert.match((await fallback.read()).text,/APPLICATION CATALOG  Plain/);
  await fallback.key('down');
  assert.match((await fallback.key('enter')).text,/Print swap.*Next post/);
  await fallback.key('q');
  await fallback.quit();
});

test('translated custom catalogs launch only with the grants supplied by the host',async t=>{
  const id = 'example.reader';
  const manifest = parseManifest(JSON.stringify({
    id,schema:1,label:'Host app',entry:'reader',version:'1.0.0',taf:'^1.3.0',requires:['settings'],
  }));
  const grants = Object.freeze({settings:{scope:'child'}});
  let received;
  const catalog = {
    discover:()=>[{id,label:manifest.label}],
    describe:()=>({manifest,grants:['settings']}),
    launch:(_,push)=>push(child=>{ received = child.services; },grants),
  };
  const parent = {locale:'es',plain:true,secret:'private',catalogPreferences:{read:()=>({schema:0,revision:0})}};
  const host = visit(t,parent,{app:ui=>catalogApp(ui,catalog)});
  assert.match((await host.read()).text,/Catálogo de aplicaciones  Texto.*Host app.*example.reader/);
  await host.click('Abrir');
  assert.deepEqual(received,grants);
  await host.quit();
});
