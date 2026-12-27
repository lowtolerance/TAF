import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {apc,controlStrings,syncterm} from '@lowtolerance/taf/term/apc';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';

function harness({claim=()=>false,waiting=false}={}) {
  let now=0,id=0;
  const timers=new Map(),seen=[],out=[];
  const clock={setTimeout(fn,ms){timers.set(++id,[now+ms,fn]);return id;},clearTimeout(n){timers.delete(n);}};
  const f=controlStrings({clock,waiting:()=>waiting,consume:s=>{seen.push(s);return claim(s);},
    output:d=>out.push(Buffer.from(d,typeof d==='string'?'latin1':undefined).toString('latin1'))});
  return {seen,text:()=>out.splice(0).join(''),put:s=>f.input(Buffer.from(s,'latin1')),
    wait(ms){now+=ms;for(const [n,[at,fn]] of [...timers]) if(at<=now){timers.delete(n);fn();}}};
}

test('APC bodies cannot close early or carry controls',()=>{
  assert.equal(syncterm('Q;JXL'),'\x1b_SyncTERM:Q;JXL\x1b\\');
  for (const body of ['','a\x1b\\b','a\nb','a\x9cb','é',null]) assert.throws(()=>apc(body),TypeError);
});
test('unsolicited strings and late state reports never become keys',()=>{
  const h=harness();
  h.put('a\x1b_Gi=5;OK\x1b\\b\x1b_SyncTERM:VER;x\x1b\\c\x1bP>|kitty\x1b\\d\x1b]11;rgb:0/0/0\x07e\x1b[=1;48;99;0;0;0;0nf');
  assert.equal(h.text(),'abcdef');
});
test('every packet boundary yields the same claimed reply and keys',()=>{
  const reply='\x1b_SyncTERM:C;L\nfile\tsum\n\x1b\\', wire='k'+reply+'z\x1b[A';
  for (let i=1;i<wire.length;i++) {
    const h=harness({waiting:true,claim:s=>s===reply});
    h.put(wire.slice(0,i));h.put(wire.slice(i));
    assert.equal(h.text(),'kz\x1b[A',String(i));
    assert.equal(h.seen.filter(s=>s===reply).length,1);
  }
});
test('late replies and paste markers survive every split without a waiter',()=>{
  const paste='\x1b[200~a\x1b_Gx\x1b\\b\x1b[201~';
  for (const seq of [paste,'\x1b_vendor;message\x1b\\','\x1b_SyncTERM:VER;x\x1b\\','\x1b[=1;48;0;0;0;0;0n']) {
    for (let i=1;i<seq.length;i++) {
      const h=harness();
      h.put('a'+seq.slice(0,i));h.put(seq.slice(i)+'b');
      assert.equal(h.text(),seq===paste?'a'+paste+'b':'ab');
    }
  }
});
test('ambiguous Escape and Alt prefixes have a bounded wait',()=>{
  for (const s of ['\x1b','\x1b_','\x1bP','\x1b[','\x1b[A']) {
    const h=harness(); h.put(s); h.wait(50); assert.equal(h.text(),s);
  }
  const w=harness({waiting:true});
  w.put('\x1b');
  assert.equal(w.text(),'');
  w.wait(60);
  assert.equal(w.text(),'\x1b');
});
test('oversized and abandoned replies are dropped without retaining input',()=>{
  const h=harness();
  h.put('a\x1b_G'+'x'.repeat(9000));h.put('y'.repeat(9000)+'\x1b');h.put('\\b');
  assert.equal(h.text(),'ab');
  h.put('\x1b_G'+'x'.repeat(9000)+'\x1b\\c');
  assert.equal(h.text(),'c');
  h.put('\x1b_Gi=1;O');h.wait(1000);h.put('d');
  assert.equal(h.text(),'d');
});
test('pasted text and high CP437 bytes stay intact',()=>{
  const h=harness();
  const paste='\x1b[200~\x1b_Gx\x1b\\\x1b[201~';
  h.put(paste.slice(0,-3));h.put(paste.slice(-3)+'\x9f\x90\x1b_Gx\x1b\\!');
  assert.equal(h.text(),paste+'\x9f\x90!');
});
test('a session drops stray replies with no protocol attached and raw mode keeps them',async t=>{
  const io=Object.assign(new EventEmitter(),{cols:80,rows:25,caps:makeCaps('ansi'),write:()=>true,close(){io.emit('close');}});
  const session=new TerminalSession(io);
  t.after(()=>session.close());
  const reply='\x1b_SyncTERM:VER;SyncTERM 1.9\x1b\\';
  io.emit('data',Buffer.from('a'+reply+'b'));
  assert.deepEqual(session.queue.map(k=>k.ch),['a','b']);
  let raw='';
  const handle=session.openRaw(b=>{raw+=b;});
  io.emit('data',Buffer.from(reply));
  assert.equal(raw,reply);
  await handle.close();
});
