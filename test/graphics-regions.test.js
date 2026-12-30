import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn, setTimeout as wait} from 'node:timers/promises';
import {inflateSync} from 'node:zlib';
import {adaptiveDisplay,rasterFrame} from '@lowtolerance/taf/term/bitmap';
import {openRemoteSession,clientDiagnostics} from '@lowtolerance/taf/term/client';
import {capsForTerm,makeCaps} from '@lowtolerance/taf/term/caps';
import {rgb} from '@lowtolerance/taf/term/screen';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';

const frame=rasterFrame({width:2,height:2,sample:(x,y)=>y ? (x ? 0 : 255) : x ? rgb(0,255,0) : 0xff0000});
const box={x:7,y:2,w:8,h:3,fit:'stretch'};
const grants={sixel:true,kittyGraphics:true,cellWidth:8,cellHeight:16};
function fixture(t,request='auto',caps=makeCaps('modern',grants),options={},host={},kind='ssh') {
  const wire=Object.assign(new MemoryTransport({caps,...options}),{kind});
  const session=new TerminalSession(wire,host);
  t.after(()=>session.close());
  const display=adaptiveDisplay(session,{request});
  session.screen.put(0,0,'MENU');
  session.screen.put(7,2,'fallback');
  session.screen.put(15,2,'right');
  session.flush();
  const read=()=>Buffer.concat(wire.take()).toString();
  wire.take();
  return {session,wire,display,read};
}

test('sample packed RGB, keep dimensions bounded and carry original RGB through Kitty',t=>{
  assert.deepEqual([...frame.pixels],[63488,2016,31,0]);
  for (const width of [1.5,0,-1,Infinity,8193,1000]) {
    assert.throws(()=>rasterFrame({width,height:1000,sample:assert.fail}),RangeError);
  }
  assert.throws(()=>rasterFrame({width:1,height:1,sample:()=>-1}),RangeError);
  const {session,display,read}=fixture(t);
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'text');
  assert.equal(display.presentRegion(frame,box),'kitty');
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'kitty');
  const wire=read();
  assert.match(wire,/^\x1b7\x1b\[3;8H\x1b_G.*s=2,v=2,c=8,r=3,q=2,m=0;.*\x1b8$/);
  assert.doesNotMatch(wire,/,x=|,y=|\[2J/);
  const b64=/m=0;([^\x1b]+)/.exec(wire)[1];
  assert.deepEqual([...inflateSync(Buffer.from(b64,'base64'))],[255,0,0,0,255,0,0,0,255,0,0,0]);
  assert.equal(display.presentRegion(frame,box),'skipped');
  session.flush();
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'text');
  assert.equal(read(),'\x1b_Ga=d,d=I,q=2,i=731;\x1b\\');
  display.release();
  assert.equal(read(),'');
});

test('Sixel projection and cleanup restore covered cells without erasing neighboring controls',t=>{
  const {display,session,read,wire}=fixture(t,'sixel');
  assert.equal(display.presentRegion(frame,box),'sixel');
  assert.match(read(),/^\x1b7\x1b\[3;8H\x1bP0;0;0q"1;1;64;48/);
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'sixel');
  session.flush();
  const out=read();
  assert.match(out,/\[3;8H\x1b\[8X.*\[5;8H\x1b\[8X.*fallback/);
  assert.doesNotMatch(out,/MENU|right|\[2J/);
  session.flush();
  assert.equal(read(),'');
  assert.equal(display.presentRegion(frame,{...box,fit:'contain'}),'sixel');
  assert.match(read(),/\[3;9H\x1bP0;0;0q"1;1;48;48/);
  wire.resize(81,26);
  assert.match(read(),/\[8X/);
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'text');
});

test('web offsets require browser opt-in and never use terminal source crop fields',t=>{
  const {display,session,read}=fixture(t,'auto',makeCaps('web',grants),{}, {},'web');
  assert.equal(display.presentRegion(frame,box),'text');
  assert.equal(read(),'');
  const hosted=adaptiveDisplay(session,{request:'auto',webRegion:true,id:732});
  assert.equal(hosted.presentRegion(frame,box),'kitty');
  assert.match(read(),/^\x1b_Ga=T,i=732,.*c=8,r=3,x=7,y=2,q=2,m=0;/);
  hosted.release();
  assert.match(read(),/d=I,q=2,i=732/);
});

test('classic, plain, unavailable, oversized and out-of-range projections keep the fallback intact',t=>{
  for (const [caps,options,host] of [[makeCaps('ansi',grants)],[makeCaps('modern',{...grants,color:16})],
    [makeCaps('modern')],[makeCaps('modern',grants),{cells:true}],
    [makeCaps('modern',grants),{},{plain:true}],[makeCaps('modern',grants),{},{linkBytesPerSecond:20}]]) {
    const {display,wire}=fixture(t,'auto',caps,options,host);
    assert.equal(display.presentRegion(frame,box),'text');
    assert.equal(wire.take().length,0);
  }
  const {display,read}=fixture(t,'sixel');
  for(const changes of [{x:-1},{y:24},{w:0},{h:NaN},{x:1.3},{fit:'unknown'}])
    assert.equal(display.presentRegion(frame,{...box,...changes}),'skipped');
  assert.equal(display.presentRegion(frame,{...box,y:22}),'text');
  assert.equal(read(),'');
});

test('a blocked write retires the region before the latest text and suppresses slow links',async t=>{
  const {session,wire,display,read}=fixture(t,'sixel',makeCaps('modern',grants),{capacity:1});
  assert.equal(display.presentRegion(frame,box),'sixel');
  session.screen.put(7,2,'updated!');
  session.flush();
  assert.equal(display.presentRegion(frame,box),'skipped');
  await wait(320);
  assert.match(read(),/\x1bP/);
  assert.match(read(),/\[8X/);
  assert.match(read(),/updated!/);
  assert.equal(clientDiagnostics(session).effective.linkQuality,'slow');
  assert.equal(display.presentRegion(frame,box),'text');
  assert.equal(read(),'');
});

for (const kind of ['ssh','telnet']) test(kind+' auto negotiation correlates Kitty, accepts Sixel geometry and keeps caller input',async t=>{
  for (const kitty of [true,false]) {
    const wire=Object.assign(new MemoryTransport({caps:capsForTerm('xterm-256color')}),{kind});
    const ready=openRemoteSession(wire);
    await turn();
    assert.equal(Buffer.concat(wire.take()).toString(),'\x1b[c');
    const da='\x1b[?62;4c';
    wire.send('x'+da);
    await turn();
    const id=/_Gi=(\d+),/.exec(Buffer.concat(wire.take()).toString())[1];
    wire.send('\x1b[6;16;8t'+(kitty?'\x1b_Gi='+id+';OK\x1b\\':'')+da);
    const session=await ready;
    t.after(()=>session.close());
    assert.equal((await session.key()).ch,'x');
    assert.equal(wire.listenerCount('data'),1);
    const selected=kitty?'kitty':'sixel';
    assert.equal(clientDiagnostics(session).effective.graphics,selected);
    assert.equal(adaptiveDisplay(session,{request:'auto'}).present(frame),selected);
    assert.equal(clientDiagnostics(session).effective.activeGraphics,selected);
    session.flush();
    assert.equal(clientDiagnostics(session).effective.activeGraphics,'text');
  }
});

test('opt-out, plain, classic and multiplexed sessions are passive',async t=>{
  for (const [term,options] of [['xterm-kitty',{detect:false}],['xterm-kitty',{plain:true}],['ansi'],['tmux-256color'],['xterm']]) {
    const wire=Object.assign(new MemoryTransport({caps:capsForTerm(term)}),{kind:'ssh'});
    const session=await openRemoteSession(wire,options);
    t.after(()=>session.close());
    assert.equal(wire.take().length,0);
    assert.equal(clientDiagnostics(session).negotiation.status,'passive');
    assert.equal(clientDiagnostics(session).effective.graphics,'text');
  }
});
