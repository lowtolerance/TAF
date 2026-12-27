import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {capsForTerm} from '@lowtolerance/taf/term/caps';
import {detectClient,capabilitiesFor} from '@lowtolerance/taf/term/client';
import {negotiateMedia} from '@lowtolerance/taf/term/media';
import {runApp} from '@lowtolerance/taf/runtime';

const ct='\x1b[=67;84;101;114;109;1;331c';
const options={granted:true,consent:true,sounds:{ping:{synth:{wave:'sine',freq:440},loop:true}}};
const take=w=>Buffer.concat(w.take()).toString();
async function fixture(t,{detect=true,plain=false,cells=false}={}) {
  const w=new MemoryTransport({caps:capsForTerm('syncterm'),cells,capacity:32});
  if (detect && !cells) {
    const p=detectClient(w,{timeoutMs:2000});
    await turn(); take(w); w.send(ct);
    await turn(); take(w); w.send('\x1b[<0;4;7c'+ct);
    await p;
  }
  const s=new TerminalSession(w,{plain});
  t.after(()=>s.close());
  return {w,s};
}

test('a name, plain, cells, missing grants or a missing bank never trigger native audio',async t=>{
  for(const config of [{detect:false},{plain:true},{cells:true},{consent:false},{granted:false},{sounds:{}}]) {
    const {s,w}=await fixture(t,config);
    const m=await negotiateMedia(s,{...options,...config});
    assert.equal(m.snapshot().route,'silent');
    assert.equal(m.audio.play('ping').active,false);
    assert.deepEqual(w.take(),[]);
    m.dispose();
  }
});

test('CTerm first, then one audio probe, CP437 typeahead and scoped channels',async t=>{
  const {s,w}=await fixture(t);
  const write=w.write.bind(w);
  w.write=b=>{
    const accepted=write(b);
    if (b.toString().includes('Q;libsndfile')) queueMicrotask(()=>{
      w.send(Buffer.of(130));
      w.send(Buffer.from('\x1b[=7;100;'));
      w.send(Buffer.from('0n'));
    });
    return accepted;
  };
  const media=await negotiateMedia(s,options);
  assert.equal(take(w),'\x1b_SyncTERM:Q;libsndfile\x1b\\');
  assert.equal((await s.key()).ch,'é');
  assert.equal(media.snapshot().route,'syncterm');
  assert.equal(media.snapshot().graphics,'text');
  assert.equal(media.snapshot().cacheAllowed,false);
  await runApp(s,async ui=>{
    assert.ok(capabilitiesFor(ui).audio.effects);
    assert.equal(capabilitiesFor(ui).audio.music,false);
    assert.ok(Object.isFrozen(capabilitiesFor(ui).audio));
    assert.equal(await ui.push(child=>capabilitiesFor(child).audio.supported),false);
    ui.services.audio.mute();
    assert.ok(capabilitiesFor(ui).audio.muted);
    ui.services.audio.mute(false);
  },{audio:media.audio});
  const v=media.audio.play('ping');
  assert.ok(v.active);
  media.dispose();
  assert.equal(v.active,false);
  assert.match(take(w),/Synth.*Flush/);
  assert.equal(media.snapshot().route,'silent');
  assert.equal(w.listenerCount('data'),1);
});

test('cache requires its own approval and unsupported tracker path stays silent',async t=>{
  for(const cacheConsent of [false,true]) {
    const {s,w}=await fixture(t);
    const module=Buffer.alloc(1084);
    module.write('M.K.',1080);
    const m=await negotiateMedia(s,{...options,sounds:{track:{module}},cacheConsent,timeout:10});
    const wire=take(w);
    assert.equal(wire.includes('Q;module'),cacheConsent);
    assert.doesNotMatch(wire,/C;[LS];/);
    assert.equal(m.snapshot().route,'silent');
    m.dispose();
  }
});

test('explicit adapter and graphics permissions are independent, disposal revokes playback',async t=>{
  const w=new MemoryTransport({caps:{...capsForTerm('xterm-kitty'),kittyGraphics:true}});
  const s=new TerminalSession(w);
  t.after(()=>s.close());
  const host={effects:true,assets:['ping'],adapter:{start(){},stop(){}}};
  const m=await negotiateMedia(s,{...options,host,graphics:'auto'});
  assert.equal(m.snapshot().route,'host');
  assert.equal(m.snapshot().graphics,'kitty');
  assert.equal(m.snapshot().audio.music,false);
  assert.ok(m.audio.play('ping').active);
  assert.deepEqual(w.take(),[]);
  s.close();
  assert.equal(m.audio.supported,false);
  assert.equal(m.snapshot().graphics,'text');
});

test('negotiated CTerm without font and select grants sends no font commands',async t=>{
  const {createSyncTermFont}=await import('@lowtolerance/taf/transport/syncterm-font');
  const {s,w}=await fixture(t);
  const font=await createSyncTermFont(s,{granted:true,fonts:new Uint8Array(4096)});
  assert.equal(font.active,false);
  assert.deepEqual(w.take(),[]);
});
