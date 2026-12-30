import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createElement as h, runView } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';

function fixture(t, app, {capacity=16,profile='ansi',onSemantics}={}) {
  const caps = makeCaps(profile,{mouse:'sgr'});
  const wire = new MemoryTransport({caps,capacity});
  const session = new TerminalSession(wire,{plain:true,mouse:'sgr',diagnostics:true,onSemantics});
  const done = runApp(session,app);
  done.catch(()=>{}); // Check the expected exit or disconnect in the test.
  t.after(async ()=>{
    session.close();
    await Promise.allSettled([done]);
  });
  async function settle() {
    for (let turn=0; turn<64; turn++) {
      await tick();
      if (session.reading && !session.queue.length) return;
    }
    assert.fail('App did not settle on one input read');
  }
  function take() {
    const bytes = Buffer.concat(wire.take());
    const text = caps.decode(bytes);
    assert.doesNotMatch(text.replaceAll('\r\n',''),/[\x00-\x1f\x7f-\x9f]/);
    return text;
  }
  const send = keys => wire.send(caps.encode(keys));
  return {session,wire,done,settle,take,send};
}

test('plain CP437 appends readable deltas, repeats on Ctrl+L and leaves Tab and Enter to the app',async t=>{
  const unhandled = [], modes = [], snapshots = [];
  const {session,wire,send,settle,take,done} = fixture(t,ui=>runView(ui,({exit,motion})=>{
    motion.setMode('full');
    modes.push(motion.mode);
    return h('column',{language:'es'},
      h('text',{},'Café │ 界\x1b[2J'),
      h('text',{decorative:true},'***'),
      h('list',{items:['Uno','Dos'],accessibleLabel:'Buzón'}),
      h('button',{onActivate:()=>exit('salir')},'Cerrar'),
      h('status',{},'Guardado'));
  },{pointer:true,onKey:({key})=>{ unhandled.push(key.ch); }}),{
    onSemantics:items=>snapshots.push(items),
  });
  const page = 'texto Café │ ??[2J\r\n> lista Buzón Uno · elegir, activar\r\nbotón Cerrar · activar\r\nestado Guardado\r\n';
  const first = Buffer.concat(wire.take());
  assert.equal(first.includes(0x82),true); // CP437 é
  assert.equal(wire.caps.decode(first),page);
  send('\x1b[B');
  await settle();
  assert.equal(take(),'> lista Buzón Dos · elegir, activar\r\n');
  send('\x0c');
  assert.equal(take(),page.replace('Uno','Dos'));
  assert.equal(session.reading,true);
  send('é');
  await settle();
  assert.deepEqual(unhandled,['é']);
  assert.equal(take(),'');
  send('\t');
  await settle();
  assert.equal(take(),'> botón Cerrar · activar\r\n');
  assert.equal(snapshots.at(-1).find(item=>item.focused).label,'Cerrar');
  assert.ok(modes.every(mode=>mode==='off'));
  send('\r');
  assert.equal(await done,'salir');
  session.close();
  assert.equal(take(),'');
  assert.equal(session.reading,false);
  assert.deepEqual(wire.eventNames(),[]);
});

test('plain output never echoes edits, masked validation or raw field names on refresh',async t=>{
  const records = [], edits = [];
  const {send,settle,take,done} = fixture(t,ui=>runView(ui,({exit})=>
    h('form',{messages:{protectedError:'Check entry'}},
      h('input',{name:'private-id',password:true,accessibleLabel:'PIN',defaultValue:'secret-pin',
        validate:value=>'Invalid '+value,onChange:e=>edits.push(e.value)}),
      h('formError',{name:'private-id'}),
      h('input',{accessibleLabel:'Subject',defaultValue:'draft-subject',onChange:e=>edits.push(e.value)}),
      h('editor',{accessibleLabel:'Body',defaultValue:'draft-body',onChange:e=>edits.push(e.value)}),
      h('button',{onActivate:()=>exit(true)},'Done'))),{profile:'modern',onSemantics:items=>records.push(items)});
  let text = take();
  assert.match(text,/input PIN protected/);
  for (const key of ['a','\r','\x0c','\t','b','\t','c','\x0c','\t']) {
    send(key);
    await settle();
    text += take();
  }
  assert.deepEqual(edits,['secret-pina','draft-subjectb','draft-bodyc']);
  assert.match(text,/Check entry/);
  assert.match(text,/> editor Body/);
  assert.doesNotMatch(text+JSON.stringify(records),/private-id|secret-pin|draft-subject|draft-body/);
  send('\r');
  assert.equal(await done,true);
});

test('plain output retains only the latest blocked prompt and clears a pending repeat on disconnect',async t=>{
  const {session,wire,send,settle,take,done} = fixture(t,ui=>runView(ui,()=>
    h('column',{},h('text',{},'Pick one'),h('menu',{items:['Alpha','Beta','Gamma']}))),{capacity:1});
  send('\x1b[B\x1b[B');
  await settle();
  assert.ok(session.diagnostics.deferredFlushes>=2);
  assert.equal(session.diagnostics.overflows,0);
  // Each take drains the previous accepted frame and admits at most one more.
  assert.match(take(),/> menu Alpha/);
  assert.equal(take(),'> menu Gamma · select, activate\r\n');
  assert.equal(take(),'');
  send('\x0c');
  send('\x1b[A');
  await settle();
  send('\x0c');
  assert.equal(take(),'text Pick one\r\n> menu Gamma · select, activate\r\n');
  assert.equal(take(),'text Pick one\r\n> menu Beta · select, activate\r\n');
  send('\x0c\x0c');
  wire.close();
  await assert.rejects(done,Disconnected);
  assert.equal(session.closed,true);
  assert.equal(session.reading,false);
  assert.deepEqual(wire.eventNames(),[]);
  assert.match(take(),/Beta/);
  assert.equal(take(),'');
});

test('a plain session never copies unlabelled cell content and rejects cell transports',async t=>{
  const cells = new MemoryTransport({cells:true});
  assert.throws(()=>new TerminalSession(cells,{plain:true}),/byte transport/);
  assert.deepEqual(cells.eventNames(),[]);
  const {take,done} = fixture(t,ui=>{
    ui.screen.put(0,0,'private buffer');
    ui.flush();
    ui.flush();
  });
  await done;
  assert.equal(take(),'No text description for this view.\r\n');
});

test('each top-level app gets a complete first page even when controls match the previous app',async t=>{
  const wire = new MemoryTransport({caps:makeCaps('ansi')});
  const session = new TerminalSession(wire,{plain:true});
  t.after(()=>session.close());
  for (const title of ['First app','Next app','Next app']) {
    const done = runApp(session,ui=>runView(ui,({exit})=>h('column',{},
      h('text',{},title),h('button',{onActivate:()=>exit('ok')},'Continue'))));
    const page = wire.caps.decode(Buffer.concat(wire.take()));
    wire.send(Buffer.from('\r'));
    assert.equal(await done,'ok');
    assert.equal(page,'text '+title+'\r\n> button Continue · activate\r\n');
  }
});

test('nested confirmation replaces the readable prompt and returns focus to the parent',async t=>{
  let notice = 'Ready';
  const {send,take,settle,done} = fixture(t,ui=>runView(ui,({confirm,exit})=>h('column',{},
    h('button',{async onActivate() {
      notice = await confirm('Send message?') ? 'Sent' : 'Canceled';
    }},'Send'),
    h('button',{onActivate:()=>exit(notice)},'Quit'),
    h('status',{},notice))));
  assert.match(take(),/> button Send/);
  send('\r');
  await settle();
  const child = take();
  assert.match(child,/Send message\?/);
  assert.match(child,/> button Cancel/);
  send('\x0c');
  assert.equal(take(),child);
  send('\r');
  await settle();
  const parent = take();
  assert.match(parent,/> button Send/);
  assert.match(parent,/status Canceled/);
  assert.doesNotMatch(parent,/Send message\?/);
  send('\t\r');
  assert.equal(await done,'Canceled');
});

test('timer refreshes stay quiet, new live messages announce once and repeats read the latest page',async t=>{
  let refresh,seconds = 0, notice = 'Running';
  const {send,take,settle,done} = fixture(t,ui=>runView(ui,({exit,invalidate})=>{
    refresh = invalidate;
    return h('column',{},h('text',{},'Time '+seconds),
      h('button',{accessibleDescription:'Elapsed '+seconds,onActivate:()=>exit(true)},'Stop'),
      h('status',{},notice));
  }));
  assert.match(take(),/Time 0/);
  seconds = 1;
  refresh();
  await settle();
  assert.equal(take(),'');
  notice = 'Finished';
  refresh();
  await settle();
  assert.equal(take(),'status Finished\r\n');
  refresh();
  await settle();
  assert.equal(take(),'');
  send('\x0c');
  assert.match(take(),/Time 1\r\n> button Stop Elapsed 1/);
  send('\r');
  assert.equal(await done,true);
});

test('plain stdio keeps local input raw and restores it without alternate screen or cursor escapes',async t=>{
  const raw = [];
  const input = Object.assign(new PassThrough(),{isTTY:true,setRawMode:value=>raw.push(value)});
  const output = Object.assign(new PassThrough(),{isTTY:true,columns:80,rows:25});
  const session = new TerminalSession(stdioTransport({input,output,alternateScreen:false}),{
    plain:true,mouse:'legacy',
  });
  t.after(()=>session.close());
  const done = runApp(session,ui=>runView(ui,()=>h('button',{},'Continue'),{pointer:true}));
  assert.equal(output.read().toString(),'> button Continue · activate\r\n');
  input.write('\x03');
  await assert.rejects(done,Disconnected);
  assert.equal(output.read(),null);
  assert.deepEqual(raw,[true,false]);
  assert.equal(input.listenerCount('data'),0);
  assert.equal(output.listenerCount('resize'),0);
});
