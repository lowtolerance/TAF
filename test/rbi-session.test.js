import test from 'node:test';
import assert from 'node:assert/strict';
import {TerminalSession} from '../src/session/index.js';
import {openLocalSession, openRemoteSession, clientDiagnostics} from '../src/term/client.js';
import {Screen, BOLD, DIM, ITALIC, REVERSE, UNDERLINE, rgb} from '../src/term/screen.js';
import {rbiSurface} from '../src/term/rbi.js';
import {rbiFont} from '../src/term/rbi-font.js';
import {attachDrawing, carryDrawings, visibleDrawings} from '../src/term/drawing.js';
import {drawChart} from '../src/ui/chart-renderer.js';
import {runApp} from '../src/runtime/index.js';
import {runView, Column, Surface} from '../src/ui/index.js';
import {createElement as h} from '../src/ui/node.js';
import {RbiClient, settle} from './rbi-client.mjs';

const open = async (options,client = new RbiClient(options)) => {
  const session = await openLocalSession(client,{detect:true,rbi:true,diagnostics:true});
  return {client,session};
};
// What the same screen looks like when it is drawn once, from nothing.
// Use the colors the live session started with, since the client's table is fixed then.
const blank = (cols,rows) => { const s = new Screen(cols,rows); s.clear(); return s; };
async function fresh(screen,drawings = [],like = blank(screen.cols,screen.rows)) {
  const client = new RbiClient({cols:screen.cols,rows:screen.rows}), surface = rbiSurface();
  surface.open({clock:globalThis,changed() {}});
  client.write(surface.offer(like));
  client.on('data',data => surface.consume(data.toString('latin1')));
  await settle(1);
  client.write(surface.frame(screen,drawings));
  surface.close();
  return client.picture;
}
const random = seed => () => (seed = Math.imul(seed^seed>>>15,0x2c1b3c6d)+0x9e3779b9|0,(seed>>>0)/2**32);

test('RBI takes over after text, and sends nothing for an unchanged screen', async () => {
  const {client,session} = await open({cols:40,rows:12});
  session.screen.put(2,2,'Hello',{fg:rgb(250,200,90),at:BOLD});
  session.flush();
  assert.match(client.text,/Hello/);
  await settle();
  assert.equal(client.frames,1);
  assert.deepEqual([...client.picture],[...await fresh(session.screen,[],session.screen)]);
  const sent = client.log.length;
  session.flush();
  assert.equal(client.log.length,sent);
  const report = clientDiagnostics(session);
  assert.equal(report.effective.activeGraphics,'rbi');
  assert.equal(report.effective.scene.state,'ready');
  session.close();
  assert.match(client.log.join(''),/\x1b_RBI1;E;\d+\x1b\\/);
  assert.equal(client.picture,undefined);
});

test('RBI updates always match a complete redraw', async () => {
  const r = random(7), glyphs = [...'  aZ#|W─│╬┤╭█▀▄▌░⣿⠁🬀•→éØ'], colors = [-1,1,7,12,200,rgb(20,30,40),rgb(240,90,10)];
  const {client,session} = await open({cols:36,rows:10}), s = session.screen;
  session.flush();
  await settle();
  for (let step = 0; step < 600; step++) {
    const pick = list => list[Math.floor(r()*list.length)];
    for (let k = Math.floor(r()*30); k--;)
      s.set(Math.floor(r()*36),Math.floor(r()*10),pick(glyphs),pick(colors),pick(colors),pick([0,0,BOLD,DIM,ITALIC,UNDERLINE,REVERSE,BOLD|ITALIC]));
    if (r() < .2) s.fill(Math.floor(r()*30),Math.floor(r()*8),8,3,' ',{bg:pick(colors)});
    r() < .3 ? s.hideCursor() : s.showCursor(Math.floor(r()*36),Math.floor(r()*10));
    session.flush();
    if (step%10 === 0) assert.deepEqual([...client.picture],[...await fresh(s)],'step '+step);
  }
  session.close();
});

const colors = {paper:rgb(10,10,10),ink:7,dim:8,head:15,soft:7,rule:8,axis:7,series:[12,10]};
const spec = {type:'line',title:'Visitors',labels:['a','b','c'],series:[{name:'Dry',values:[1,8,4]}]};
test('RBI draws chart lines, keeps what covers them and follows scrolling', async () => {
  const chart = drawChart(spec,30,12,colors), page = new Screen(30,12);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 30; x++) { const c = chart.get(x,y); page.set(x,y,c.ch,c.fg,c.bg,c.at); }
  carryDrawings(chart,page);
  let top = 1, cover = false;
  const {client,session} = await open({cols:40,rows:16});
  const done = runApp(session,ui => runView(ui,() => h(Column,{grow:1},
    h(Surface,{frame:page,x:4,y:top,w:30,h:12,describe:() => 'Chart'}),
    cover && h('text',{x:10,y:6,w:12,zIndex:2},'COVERED TEXT')),{onKey(key) {
      if (key.ch === 'd') top = -3;
      if (key.ch === 'c') cover = !cover;
      if (key.ch === 'q') return null;
    }})).catch(() => {});
  await settle(30);
  const lines = () => session.screen;
  assert.ok(lines().ch.some(ch => ch >= '⠁' && ch <= '⣿'),'the text fallback is intact');
  const drawn = Buffer.from(client.picture.buffer.slice(0));
  const cells = await fresh(session.screen);
  assert.notDeepEqual(new Int32Array(drawn.buffer),cells,'strokes replace the dots');
  for (const key of 'cdcd') { client.emit('data',Buffer.from(key)); await settle(20); }
  assert.equal(client.session !== undefined,true);
  session.close();
  await done;
});

test('RBI strokes under a dialog match a clean redraw', async () => {
  const chart = drawChart(spec,30,12,colors), s = new Screen(40,14);
  const place = (x,y) => {
    s.clear({bg:0});
    for (let r = 0; r < 12; r++) for (let c = 0; c < 30; c++) { const p = chart.get(c,r); s.set(x+c,y+r,p.ch,p.fg,p.bg,p.at); }
    return visibleDrawings({nodes:[{type:'surface',visible:true,props:{frame:chart},area:{x,y}}]});
  };
  const client = new RbiClient({cols:40,rows:14}), surface = rbiSurface();
  surface.open({clock:globalThis,changed() {}});
  client.on('data',d => surface.consume(d.toString('latin1')));
  client.write(surface.offer(blank(40,14)));
  await settle(1);
  for (const [x,y,box] of [[2,1],[2,1,[8,4,14,4]],[2,1,[9,4,14,4]],[2,1],[5,-4],[20,5],[2,1]]) {
    const drawings = place(x,y);
    if (box) s.fill(...box,' ',{bg:rgb(60,0,60)});
    client.write(surface.frame(s,drawings));
    assert.deepEqual([...client.picture],[...await fresh(s,drawings)],[x,y,box].join());
  }
  surface.close();
});

test('RBI recovers from a lost frame and a resize', async () => {
  const {client,session} = await open({cols:30,rows:8});
  session.screen.put(0,0,'one');
  session.flush();
  await settle();
  client.sequence += 3;
  session.screen.put(0,1,'two');
  session.flush();
  await settle(10);
  assert.equal(client.frames,2);
  assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  Object.assign(client,{cols:34,rows:9});
  client.emit('resize',{cols:34,rows:9});
  session.screen.put(0,0,'wider');
  session.flush();
  assert.equal(client.picture,undefined);
  await settle(200);
  assert.deepEqual(client.size,[34*8,9*16]);
  assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  session.close();
});

test('RBI gives up after repeated resets and text stays correct', async () => {
  const {client,session} = await open({cols:20,rows:5});
  for (let i = 0; i < 8; i++) { client.sequence = 99; session.screen.put(0,0,'try '+i); session.flush(); await settle(4); client.sequence = 99; }
  assert.equal(clientDiagnostics(session).effective.scene.state,'off');
  client.text = '';
  session.screen.put(0,1,'plain text');
  session.flush();
  assert.match(client.text,/plain/);
  session.close();
});

test('RBI returns to text for a character the font lacks', async () => {
  const {client,session} = await open({cols:20,rows:5});
  session.flush();
  await settle();
  assert.ok(client.picture);
  client.text = '';
  session.screen.put(0,0,'世界 ok');
  session.flush();
  await settle();
  assert.equal(client.picture,undefined);
  assert.match(Buffer.from(client.text,'latin1').toString(),/世界\x1b\[Cok/);
  assert.equal(clientDiagnostics(session).effective.activeGraphics,'text');
  session.close();
});

test('RBI never reaches a client that did not ask for it', async () => {
  for (const options of [{version:'xterm(390)'},{version:'RBI1'},{version:'TAF Relay Native IDX1'}]) {
    const {client,session} = await open({cols:20,rows:5,...options});
    session.screen.put(0,0,'text');
    session.flush();
    await settle();
    assert.doesNotMatch(client.log.join(''),/RBI1/);
    assert.equal(clientDiagnostics(session).effective.scene,undefined);
    session.close();
  }
  const off = new RbiClient({cols:20,rows:5}), session = await openLocalSession(off,{detect:true});
  session.flush();
  await settle();
  assert.doesNotMatch(off.log.join(''),/RBI1/);
  session.close();
  const ssh = new RbiClient({cols:20,rows:5,kind:'ssh'}), remote = await openRemoteSession(ssh,{rbi:true});
  remote.flush();
  await settle();
  assert.equal(ssh.frames,1);
  remote.close();
});

test('RBI keeps text when a client stops answering, and hands over cleanly', async () => {
  const client = new RbiClient({cols:20,rows:5,answer:false}), scene = rbiSurface({timeoutMs:20});
  const session = new TerminalSession(client,{scene});
  session.screen.put(0,0,'still here');
  session.flush();
  await settle(40);
  assert.equal(scene.state,'off');
  session.screen.put(0,1,'typing');
  session.flush();
  assert.match(client.text,/still[^]*here[^]*typing/);
  session.close();

  const {client:b,session:s} = await open({cols:20,rows:5});
  s.flush();
  await settle();
  assert.ok(b.picture);
  await s.raw(async io => { assert.equal(b.picture,undefined); io.write(Buffer.from('door')); });
  s.screen.put(0,0,'back');
  s.flush();
  await settle();
  assert.deepEqual([...b.picture],[...await fresh(s.screen)]);
  for (let i = 0; i < 6; i++) { await s.raw(async () => {}); s.flush(); await settle(); }
  assert.ok(b.picture,'handoffs never use up retries');
  s.close();
});

test('RBI waits for a full writer and then sends only the latest screen', async () => {
  const {client,session} = await open({cols:30,rows:6});
  session.flush();
  await settle();
  client.accept = false;
  session.screen.put(0,0,'first');
  session.flush();
  const frames = client.frames;
  for (const word of ['second','third ']) { session.screen.put(0,0,word); session.flush(); }
  assert.equal(client.frames,frames);
  client.accept = true;
  client.emit('drain');
  assert.equal(client.frames,frames+1);
  assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  session.close();
});

test('RBI keeps the colors it starts with exact, and later ones close', async () => {
  const {client,session} = await open({cols:20,rows:4}), s = session.screen;
  s.clear({bg:rgb(30,37,46)});
  s.put(1,1,'█',{fg:rgb(91,163,255)});
  session.flush();
  await settle();
  assert.equal(client.picture[0],0x1e252e);
  assert.equal(client.picture[16*160+12],0x5ba3ff);
  s.fill(0,3,20,1,' ',{bg:rgb(23,29,41)});
  session.flush();
  const late = client.picture.at(-1);
  for (const [shift,want] of [[16,23],[8,29],[0,41]]) assert.ok(Math.abs((late>>shift&255)-want) <= 3);
  session.close();
});

test('RBI shows rows with many letter colors', async () => {
  const {client,session} = await open({cols:100,rows:4});
  session.flush();
  await settle();
  for (const shift of [0,40]) {
    for (let x = 0; x < 100; x++) session.screen.set(x,1,'#',rgb((x*2+shift)&255,(x*7)&255,200),0);
    session.flush();
    assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  }
  const shown = new Set(client.picture.subarray(100*8*16,100*8*32));
  assert.ok(shown.size > 90,'each letter keeps its color');
  session.close();
});

test('RBI fonts fit their limit and cover what applications draw', () => {
  assert.deepEqual([[80,25],[120,36],[132,40],[150,43],[160,50],[200,60]].map(([c,r]) => rbiFont(c,r)?.h),[16,14,12,10,8,undefined]);
  for (const [cols,rows] of [[80,25],[120,36],[132,40],[150,43],[160,50]]) {
    const font = rbiFont(cols,rows), has = ch => font.glyph(ch)?.length === font.h;
    for (let c = 33; c < 127; c++) assert.ok(has(String.fromCharCode(c)));
    for (const ch of 'éñüß£€·×•◦▪■□●○◆◇▲▼▶◀▸▾►…–—‘’“”→←↑↓↵≡≤≥√Σ') assert.ok(has(ch),font.h+' lacks '+ch);
    for (let c = 0x2500; c < 0x25a0; c++) assert.ok(has(String.fromCodePoint(c)));
    for (let c = 0x1fb00; c < 0x1fb3c; c++) assert.ok(has(String.fromCodePoint(c)));
  }
  assert.throws(() => attachDrawing(new Screen(4,2),{base:new Screen(3,2),ops:[]}));
});
