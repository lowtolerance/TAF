import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {capsForTerm, makeCaps} from '@lowtolerance/taf/term/caps';
import {graphicsMode} from '@lowtolerance/taf/term/bitmap';
import {clients, identifyClient, clientDiagnostics, clientCaps, detectClient, inspectClient, capabilitiesFor} from '@lowtolerance/taf/term/client';

const da = '\x1b[?62;4;22c', ct = '\x1b[=67;84;101;114;109;1;331c';
const win = '\x1b[?61;4;6;7;14;21;22;23;24;28;32;42c';
const mouse = '\x1b[?1006;2$y', cell = '\x1b[6;18;9t';
const memory = (term='xterm-256color',opts={}) => new MemoryTransport({caps:capsForTerm(term),...opts});
const take = t => Buffer.concat(t.take()).toString();
function split(t,text) { for (const byte of Buffer.from(text)) t.send(Buffer.of(byte)); }

test('client registry normalizes specific hints, protects private values and respects multiplexers', () => {
  assert.equal(new Set(clients.map(c=>c.id)).size,clients.length);
  assert.ok(Object.isFrozen(clients) && clients.every(Object.isFrozen));
  for (const [term,id] of Object.entries({
    SyncTERM:'syncterm',NetRunner:'netrunner',Qodem:'qodem','ansi-bbs':'ansi',
    'ms-terminal':'windows-terminal','xterm-kitty':'kitty','xterm-ghostty':'ghostty',
    'WezTerm':'wezterm','iTerm.app':'iterm2',alacritty:'alacritty',foot:'foot',
    'putty-256color':'putty','xterm-256color':'xterm',tmux:'tmux','screen-256color':'screen',
    'xterm.invalid\x1b':'unknown','__proto__':'unknown',
  })) assert.equal(identifyClient(term).id,id,term);
  const env = {WT_SESSION:'PRIVATE-SESSION-ID'};
  const caps = capsForTerm('xterm-256color',env);
  assert.equal(caps.color,'truecolor');
  const report = inspectClient(new MemoryTransport({caps}));
  assert.equal(report.client.id,'windows-terminal');
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
  assert.equal(identifyClient('screen',env).id,'screen');
  assert.equal(capsForTerm('syncterm',env).color,16);
  assert.equal(identifyClient('xterm',{TERM_PROGRAM:'iTerm.app',TERM_PROGRAM_VERSION:'3.5.0'}).version,'3.5.0');
  assert.equal(capsForTerm('xterm-kitty').mouse,undefined);
  assert.equal(graphicsMode(capsForTerm('xterm-kitty'),'auto'),'text');
});

test('preferences change encoding and quirks together and cannot grant mouse or graphics', () => {
  const caps = clientCaps(makeCaps('modern'),{encoding:'cp437',color:16,mouse:'sgr'});
  assert.equal(caps.encode('é')[0],130);
  assert.equal(caps.avoidLastCell,true);
  assert.equal(caps.mouse,'none');
  assert.throws(()=>clientCaps(caps,{kittyGraphics:true}),RangeError);
  assert.throws(()=>clientCaps(caps,{encoding:'auto'}),RangeError);
});

test('Windows-style DA1, independent mode replies, resize and hidden host diagnostics', async () => {
  const t = memory();
  const p = detectClient(t,{allow:{sixel:true,mouse:true}});
  await turn();
  assert.equal(take(t),'\x1b[c');
  split(t,win);
  await turn();
  const request = take(t);
  assert.match(request,/16t/);
  assert.doesNotMatch(request,/_G|5n|6n|52;/);
  split(t,'é\x1b[A'+cell+mouse+'\x1b[?2004;4$y\x1b[?2026;1$y'+win+'a');
  const caps = await p;
  t.send('b');
  assert.equal(graphicsMode(caps,'auto'),'sixel');
  assert.equal(caps.mouse,'sgr');
  assert.deepEqual(inspectClient(t).features,{sixel:true,cellWidth:9,cellHeight:18,
    sgrMouse:true,bracketedPaste:false,synchronizedOutput:true});
  const session = new TerminalSession(t);
  assert.equal(t.listenerCount('data'),1);
  assert.deepEqual(session.queue.map(k=>k.ch??k.name),['é','up','a','b']);
  await runApp(session, async ui=>{
    const view = capabilitiesFor(ui);
    assert.ok(Object.isFrozen(view) && view.pointer);
    assert.equal(view.client,undefined);
    assert.equal(view.features,undefined);
    t.resize(92,33);
    assert.equal(capabilitiesFor(ui).cols,92);
    assert.equal(await ui.push(child=>capabilitiesFor(child).rows),33);
  });
  session.close();
  assert.equal(t.listenerCount('data'),0);
});

test('Kitty accepts only a correlated graphics acknowledgement and handles flags zero', async () => {
  for (const answer of ['OK','ENOENT','wrong']) {
    const t = memory();
    const p = detectClient(t,{allow:{kittyGraphics:true}});
    await turn(); take(t);
    t.send(da);
    await turn();
    const id = /_Gi=(\d+),/.exec(take(t))[1];
    split(t,'\x1bP>|kitty(0.39.0)\x1b\\\x1b[?0u\x1b_Gi='+
      (answer==='wrong'?'0':id)+';'+(answer==='ENOENT'?answer:'OK')+'\x1b\\'+da);
    const caps = await p;
    const {features,client} = inspectClient(t);
    assert.equal(client.id,'kitty');
    assert.equal(client.version,'0.39.0');
    assert.equal(caps.color,'truecolor');
    assert.equal(features.kittyKeyboardFlags,0);
    assert.equal(graphicsMode(caps,'auto'),answer==='OK'?'kitty':'text');
    assert.equal(features.kittyGraphics,answer==='wrong'?undefined:answer==='OK');
    t.close();
  }
});

test('CTerm stays on classic wire even when it reports fonts, mouse, Sixel and physical keys', async () => {
  const t = memory('ANSI-BBS');
  const p = detectClient(t,{allow:{mouse:true,sixel:true,kittyGraphics:true}});
  await turn(); take(t);
  t.send(Buffer.of(130));
  split(t,ct);
  await turn();
  assert.equal(take(t),'\x1b[<0c\x1b[c');
  split(t,'\x1b[<0;1;4;6;7;8;9c'+ct);
  const caps = await p;
  const {client,features} = inspectClient(t);
  assert.equal(client.id,'syncterm');
  assert.equal(features.ctermRevision,'1.331');
  assert.ok(features.fonts && features.sixel && features.mouse && features.physicalKeys && features.gamepad);
  assert.equal(features.sgrMouse,undefined);
  assert.equal(caps.mouse,undefined);
  assert.equal(caps.encoding,'cp437');
  assert.equal(graphicsMode(caps,'auto'),'text');
  const session = new TerminalSession(t);
  assert.deepEqual(await session.key(),{name:'char',ch:'é'});
  session.close();
});

test('VT100 option 4 is not Sixel and mode evidence alone never enables output', async () => {
  for (const first of ['\x1b[?1;4c',da]) {
    const t = memory('vt100');
    const p = detectClient(t);
    await turn(); take(t);
    t.send(first);
    await turn();
    if (first===da) t.send(mouse+cell+da);
    else assert.equal(take(t),'');
    const caps = await p;
    assert.equal(inspectClient(t).features.sixel,first===da?true:undefined);
    assert.equal(graphicsMode(caps,'auto'),'text');
    assert.equal(caps.mouse,undefined);
    t.close();
  }
});

test('virtual, plain, basic, redirected and multiplexed paths send no probes', async () => {
  for (const term of ['tmux','screen','dumb','plain','web','stdio']) {
    const t = memory(term);
    if (['web','stdio'].includes(term)) t.kind = term;
    await detectClient(t,{plain:term==='plain'});
    assert.equal(take(t),'');
    t.send('x');
    const s = new TerminalSession(t,{plain:term==='plain'});
    assert.equal((await s.key()).ch,'x');
    if (term==='plain') assert.equal(capabilitiesFor(s).color,0);
    s.close();
  }
  const t = memory('xterm',{cells:true});
  assert.equal(inspectClient(t).client.id,'cells');
  await assert.rejects(detectClient(t),/byte transport/);
  const s = new TerminalSession(t,{keyPhases:true});
  assert.equal(capabilitiesFor(s).keyPhases,true);
  s.close();
});

test('timeout preserves typeahead and excludes late split replies from the keyboard', async () => {
  const t = memory();
  const p = detectClient(t,{timeoutMs:10});
  t.send('a');
  await p;
  assert.equal(inspectClient(t).status,'timeout');
  const s = new TerminalSession(t);
  split(t,da+'b');
  assert.deepEqual(s.queue.map(k=>k.ch),['a','b']);
  assert.deepEqual(inspectClient(t).features,{});
  t.send('\x1b');
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.equal(s.queue.at(-1).name,'escape');
  s.close();
});

test('busy input, hangup, flood, invalid policy and backpressure are bounded', async () => {
  const t = memory();
  await assert.rejects(detectClient(t,{timeoutMs:0}),RangeError);
  await assert.rejects(detectClient(t,{allow:{mouse:1}}),TypeError);
  const p = detectClient(t);
  assert.throws(()=>new TerminalSession(t),/Await/);
  await assert.rejects(detectClient(t),/already/);
  t.close();
  await assert.rejects(p,/Disconnected/);
  assert.equal(t.listenerCount('data'),0);
  for (const flood of [true,false]) {
    const held = memory('xterm',{capacity:1});
    const result = detectClient(held,{timeoutMs:12});
    if (flood) held.send('x'.repeat(4097));
    await assert.rejects(result,/Disconnected/);
    assert.equal(held.listenerCount('drain'),0);
  }
  const b = memory('xterm',{capacity:1});
  const waiting = detectClient(b);
  await turn();
  b.send(da);
  await turn();
  assert.equal(take(b),'\x1b[c');
  await turn();
  b.send(da);
  assert.match(take(b),/16t/);
  await waiting;
  b.close();
});

test('200 simultaneous caller profiles keep grants and typeahead isolated', async () => {
  await Promise.all(Array.from({length:200},async (_,i)=>{
    const t = memory();
    const p = detectClient(t,{allow:{mouse:!!(i%2)},timeoutMs:2000});
    await Promise.resolve();
    t.send(String(i)+da);
    await Promise.resolve();
    t.send(mouse+da);
    const caps = await p;
    assert.equal(caps.mouse,i%2?'sgr':undefined);
    const s = new TerminalSession(t);
    assert.equal(s.queue.map(k=>k.ch).join(''),String(i));
    s.close();
    assert.equal(t.listenerCount('data'),0);
  }));
});

test('an unsent batch, a paste and a late reply cannot grant capabilities or steal custom input', async () => {
  const t = memory();
  const p = detectClient(t,{allow:{mouse:true,sixel:true}});
  await turn(); take(t);
  const early = mouse+cell+da;
  t.send(da+early);
  await turn();
  assert.match(take(t),/16t/);
  const pasted = '\x1b[200~'+mouse+cell+da+'\x1b[201~';
  split(t,pasted);
  t.send(da);
  const caps = await p;
  assert.equal(caps.mouse,undefined);
  assert.equal(graphicsMode(caps,'auto'),'text');
  let text = '';
  const session = new TerminalSession(t,{createDecoder:()=>({write:b=>{text+=b;},reset(){}})});
  const after = 'x'+cell+'y'+mouse+'z';
  t.send(after);
  assert.equal(text,early+pasted+after);
  session.close();
});

test('a timeout freezes partial evidence and drains delayed fragments without applying grants', async () => {
  const t = memory();
  const p = detectClient(t,{timeoutMs:40,allow:{mouse:true,sixel:true}});
  await Promise.resolve();
  t.send(da);
  await Promise.resolve();
  t.send(mouse+cell);
  const caps = await p;
  assert.equal(caps.mouse,undefined);
  assert.equal(graphicsMode(caps,'auto'),'text');
  const session = new TerminalSession(t);
  t.send('\x1b');
  await new Promise(done=>setTimeout(done,20));
  t.send(da.slice(1)+'q');
  assert.deepEqual(session.queue,[{name:'char',ch:'q'}]);
  session.close();
});

test('missing and unreasonable geometry keep Sixel disabled, caller color choice wins', async () => {
  for (const size of ['','\x1b[6;9999;40t',cell]) {
    const t = memory();
    const p = detectClient(t,{allow:{sixel:true},choices:size===cell?{color:16}:{}});
    await Promise.resolve();
    t.send(da);
    await Promise.resolve();
    t.send(size+da);
    assert.equal(graphicsMode(await p,'auto'),'text');
    t.close();
  }
});

test('host report separates observed features from grants and keeps private state out',async t=>{
  const wire=memory('ms-terminal');
  wire.remote='private-address';
  const pending=detectClient(wire,{timeoutMs:2000});
  await turn();
  let bytes=take(wire).length;
  wire.send(win);
  await turn();
  bytes+=take(wire).length;
  wire.send(cell+mouse+win+'private-input');
  await pending;
  const session=new TerminalSession(wire,{mouse:false});
  t.after(()=>session.close());
  const report=clientDiagnostics(session);
  assert.equal(report.negotiation.queryBytes,bytes);
  assert.equal(report.negotiation.status,'complete');
  assert.equal(report.client.id,'windows-terminal');
  assert.equal(report.observed.sixel,true);
  assert.equal(report.effective.graphics,'text');
  assert.ok(report.reasons.includes('bitmap-unavailable'));
  assert.ok(report.reasons.includes('pointer-disabled'));
  assert.equal(report.counters,null);
  assert.doesNotMatch(JSON.stringify(report),/private-|u001b|version/);
  assert.equal(take(wire),'');
  assert.equal((await session.key()).ch,'p');
  await runApp(session,async ui=>{
    assert.throws(()=>clientDiagnostics(ui),TypeError);
    await ui.push(child=>assert.throws(()=>clientDiagnostics(child),TypeError));
  });
});

test('passive reports stay silent and frozen on classic, plain and cell hosts',t=>{
  for(const mode of ['ansi','plain','cells']) {
    const wire=memory('SyncTERM',{cells:mode==='cells'});
    const s=new TerminalSession(wire,{plain:mode==='plain',diagnostics:true});
    t.after(()=>s.close());
    const report=clientDiagnostics(s);
    assert.equal(report.negotiation.queryBytes,0);
    assert.equal(report.negotiation.status,'passive');
    assert.ok(report.reasons.includes(mode==='ansi'?'classic':mode));
    assert.equal(wire.take().length,0);
    for(const value of Object.values(report)) if(typeof value==='object') assert.ok(Object.isFrozen(value));
    wire.resize(92,33);
    assert.equal(report.effective.cols,80);
    assert.equal(clientDiagnostics(s).effective.cols,92);
    s.close();
    assert.equal(clientDiagnostics(s).state,'closed');
    assert.equal(clientDiagnostics(s).effective.maxFPS,0);
  }
});

test('diagnostic counters distinguish blocked frames, coalescing and drain recovery',t=>{
  const wire=memory('xterm-kitty',{capacity:1,caps:makeCaps('modern',{kittyGraphics:true})});
  const s=new TerminalSession(wire,{diagnostics:true});
  t.after(()=>s.close());
  let time=1;
  t.mock.method(performance,'now',()=>time);
  assert.ok(s.tryBitmap(Buffer.from('synthetic')));
  const first=clientDiagnostics(s);
  assert.equal(first.effective.linkQuality,'blocked');
  s.flush();
  time+=320;
  wire.take();wire.take();
  const last=clientDiagnostics(s);
  assert.equal(first.counters.drains,0);
  assert.equal(last.counters.bitmapFrames,1);
  assert.equal(last.counters.frames,2);
  assert.ok(last.counters.frameBytes>9);
  assert.equal(last.counters.slowDrains,1);
  assert.equal(last.counters.maxDrainMs,320);
  assert.equal(last.counters.deferredFlushes,1);
  assert.equal(last.effective.linkQuality,'slow');
  assert.equal(last.effective.graphics,'text');
});

test('unanswered probe is explicit and diagnostics never restart negotiation',async t=>{
  const wire=memory();
  await detectClient(wire,{timeoutMs:15});
  const sent=take(wire);
  const s=new TerminalSession(wire);
  t.after(()=>s.close());
  const report=clientDiagnostics(s);
  assert.ok(report.reasons.includes('timeout'));
  assert.equal(report.negotiation.queryBytes,sent.length);
  assert.ok(report.negotiation.elapsedMs>=0);
  assert.equal(take(wire),'');
});
