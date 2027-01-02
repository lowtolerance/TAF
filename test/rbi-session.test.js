import test from 'node:test';
import assert from 'node:assert/strict';
import {TerminalSession} from '../src/session/index.js';
import {openLocalSession, openRemoteSession, clientDiagnostics} from '../src/term/client.js';
import {Screen, BOLD, DIM, ITALIC, REVERSE, UNDERLINE, rgb} from '../src/term/screen.js';
import {adaptiveDisplay, bitmapSurface} from '../src/term/bitmap.js';
import {rbiSurface} from '../src/term/rbi.js';
import {charWidth} from '../src/term/width.js';
import {RIGHT, loadWideFont, rbiFont} from '../src/term/rbi-font.js';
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
async function fresh(screen,drawings = [],like = blank(screen.cols,screen.rows),view = false) {
  const client = new RbiClient({cols:screen.cols,rows:screen.rows}), surface = rbiSurface({view});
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

test('RBI draws Chinese, Korean, emoji and flags, and repairs cut pairs', async () => {
  await loadWideFont();
  const {client,session} = await open({cols:30,rows:5}), s = session.screen;
  session.flush();
  await settle();
  const ink = (x,y) => { let n = 0; for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) n += client.picture[(y*16+j)*240+x*8+i] !== 0; return n; };
  s.put(0,0,'世界 안녕 🚀 ok',{fg:15,bg:0});
  s.set(0,1,'🇺🇸',15,0);
  session.flush();
  assert.equal(client.frames,2);
  assert.deepEqual([...client.picture],[...await fresh(s)]);
  for (const x of [0,1,2,3,5,6,7,8,10,11]) assert.ok(ink(x,0) > 4,'column '+x);
  s.set(1,0,'x',15,0);
  s.set(5,0,'y',15,0);
  session.flush();
  assert.deepEqual([...client.picture],[...await fresh(s)]);
  assert.equal(ink(0,0),0);
  for (const h of [14,12,10,8]) {
    const font = rbiFont(...{14:[120,36],12:[132,40],10:[150,43],8:[160,50]}[h]);
    for (const half of 'LR') assert.ok(font.glyph(half+RIGHT+'界').some(Boolean) && font.glyph(half+RIGHT+'界').length === h);
  }
  session.close();
});

test('RBI uses text for a character no font has, and returns by itself', async () => {
  const {client,session} = await open({cols:20,rows:5});
  session.flush();
  await settle();
  client.text = '';
  session.screen.put(0,0,'\ue123 private');
  session.flush();
  assert.equal(client.picture,undefined);
  assert.match(client.text,/private/);
  assert.equal(clientDiagnostics(session).effective.scene.state,'resting');
  session.screen.put(0,0,'  public ');
  session.flush();
  await settle(1100);
  assert.ok(client.picture,'no new flush or resize was needed');
  assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  session.close();
});

test('RBI hands over current text when a client selects, and keeps the picture', async () => {
  const {client,session} = await open({cols:30,rows:5,version:'TAF Relay Native RBI1 VIEW1'});
  session.screen.put(0,0,'before');
  session.flush();
  await settle();
  assert.ok(client.view);
  for (const invalid of [false,true]) {
    session.screen.put(0,0,invalid ? 'again!' : 'after ');
    if (invalid) session.screen.invalidate();
    session.flush();
    const picture = [...client.picture], frames = client.frames;
    client.text = '';
    client.askText();
    await settle();
    assert.match(client.text,invalid ? /again!/ : /aft/);
    assert.doesNotMatch(client.text,/\x1b\[2J/);
    assert.equal(client.texts,invalid ? 2 : 1);
    assert.deepEqual([...client.picture],picture);
    assert.equal(client.frames,frames);
  }
  client.accept = false;
  session.screen.put(0,1,'x');
  session.flush();
  client.askText();
  await settle();
  assert.equal(client.texts,2);
  client.accept = true;
  client.emit('drain');
  assert.equal(client.texts,3);
  const {client:b,session:old} = await open({cols:30,rows:5});
  old.flush();
  await settle();
  assert.doesNotMatch(b.log.join(''),/RBI1;V/);
  session.close(); old.close();
});

test('RBI draws the largest session for a client that takes large pictures', async () => {
  const {client,session} = await open({cols:200,rows:60,version:'TAF Relay Native RBI1 VIEW1'});
  session.screen.put(190,59,'corner');
  session.flush();
  await settle(60);
  assert.deepEqual(client.size,[1600,960]);
  assert.deepEqual([...client.picture],[...await fresh(session.screen,[],undefined,true)]);
  session.close();
  assert.equal(rbiFont(300,120,2359296).h,8);
  assert.equal(rbiFont(160,50,2359296).h,16);
  const small = await open({cols:200,rows:60});
  small.session.flush();
  await settle();
  assert.equal(small.client.frames,0);
  small.session.close();
});

test('RBI draws art where every cell has its own colors', async () => {
  const {client,session} = await open({cols:100,rows:36}), s = session.screen;
  session.flush();
  await settle();
  for (const k of [0,9]) {
    for (let y = 0; y < 36; y++) for (let x = 0; x < 100; x++)
      s.set(x,y,x%3 ? '▀' : String.fromCharCode(33+(x*7+y*3+k)%94),rgb(x*5+k&255,y*7&255,(x+y)*3&255),rgb(x+k&63,y&63,40));
    session.flush();
    assert.equal(clientDiagnostics(session).effective.activeGraphics,'rbi');
    assert.deepEqual([...client.picture],[...await fresh(s)]);
  }
  session.close();
});

test('RBI skips color drift within the screen tolerance, without letting it build up', async () => {
  const {client,session} = await open({cols:20,rows:4}), s = session.screen;
  s.tolerance = 8;
  s.clear({bg:rgb(40,40,40)});
  session.flush();
  await settle();
  const frames = client.frames;
  s.clear({bg:rgb(44,44,44)});
  session.flush();
  assert.equal(client.frames,frames);
  for (const v of [48,52,60]) { s.clear({bg:rgb(v,v,v)}); session.flush(); }
  assert.ok(client.frames > frames);
  assert.ok(Math.abs((client.picture[0]&255)-60) <= 8+5);
  session.close();
});

test('RBI steps aside for another image and comes back', async () => {
  const {client,session} = await open({cols:20,rows:5});
  session.screen.put(0,0,'old');
  session.flush();
  await settle();
  session.screen.put(0,0,'new');
  session.flush();
  client.text = '';
  assert.equal(session.tryBitmap(Buffer.from('\x1b_Gimage\x1b\\')),true);
  assert.equal(client.picture,undefined);
  assert.match(client.text,/new[^]*Gimage/,'text, then the image');
  session.screen.put(0,1,'caption');
  session.flush();
  assert.match(client.text,/caption/);
  await settle(1100);
  assert.ok(client.picture);
  session.close();
});

test('RBI leaves a quiet image alone until it is released, and honors a hold', async () => {
  const client = new RbiClient({cols:20,rows:5}), scene = rbiSurface();
  Object.assign(client.caps,{kittyGraphics:true});
  const session = new TerminalSession(client,{scene,bitmap:caps => bitmapSurface(caps,'auto')});
  session.screen.put(0,0,'text');
  session.flush();
  await settle();
  assert.ok(client.picture);
  const display = adaptiveDisplay(session,{request:'auto'});
  const frame = {width:8,height:8,pixels:new Uint16Array(64).fill(999)};
  assert.equal(display.presentRegion(frame,{x:2,y:1,w:4,h:2}),'kitty');
  const sent = client.log.length;
  await settle(1200);
  assert.equal(client.log.length,sent,'nothing disturbs the image');
  display.release();
  session.flush();
  await settle(1100);
  assert.ok(client.picture);

  const first = scene.hold(), second = scene.hold();
  assert.equal(client.picture,undefined);
  session.screen.put(0,2,'door');
  session.flush();
  first(); first();
  await settle(1100);
  assert.equal(client.picture,undefined);
  second();
  await settle(20);
  assert.ok(client.picture);
  assert.deepEqual([...client.picture],[...await fresh(session.screen)]);
  session.close();
});

test('RBI works with a host decoder, which still sees every other reply', async () => {
  const client = new RbiClient({cols:20,rows:5}), seen = [], scene = rbiSurface();
  const session = new TerminalSession(client,{scene,createDecoder:emit => ({write(data) { seen.push(data.toString('latin1')); if (data.includes('k')) emit({name:'char',ch:'k'}); },reset() {}})});
  session.flush();
  await settle();
  assert.equal(client.frames,1);
  assert.deepEqual(seen,[]);
  for (const reply of ['\x1b_Gi=1;OK\x1b\\','\x1b_RBI1;A;999999;0\x1b\\','\x1b[5;5R','k']) client.emit('data',Buffer.from(reply));
  await settle(80);
  assert.equal(seen.join(''),'\x1b_Gi=1;OK\x1b\\\x1b_RBI1;A;999999;0\x1b\\\x1b[5;5Rk');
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

// Chat, logs and lists: a block moves, its neighbors do not.
async function scrolling(seed, steps, size = {cols:44,rows:14}) {
  const r = random(seed), n = k => Math.floor(r()*k), pick = list => list[n(list.length)];
  const {client,session} = await open(size), s = session.screen;
  const glyphs = [...'  abcXYZ019.:|─│█▄░é'], few = [7,12,rgb(200,210,240),rgb(90,90,120)], many = Array.from({length:40},(_,i) => rgb(40+i*5,250-i*6,i*3));
  const cell = (x,y,palette = few) => s.set(x,y,pick(glyphs),pick(palette),r() < .1 ? rgb(40,20,60) : -1,r() < .1 ? pick([BOLD,DIM,ITALIC,UNDERLINE,REVERSE]) : 0);
  await loadWideFont();
  session.flush();
  await settle();
  for (let y = 0; y < s.rows; y++) for (let x = 0; x < s.cols; x++) cell(x,y);
  session.flush();
  let box = {a:0,b:s.cols-10,top:2,end:s.rows-2};
  for (let step = 0; step < steps; step++) {
    if (r() < .04) { const a = n(s.cols-8), top = n(s.rows-5); box = {a,b:a+6+n(s.cols-a-5),top,end:top+4+n(s.rows-top-3)}; }
    const {a,b,top,end} = box, d = pick([1,1,1,2,3,-1,-2]), was = s.snapshot(), palette = r() < .15 ? many : few;
    if (r() < .85) for (let y = top; y < end; y++) for (let x = a; x < b; x++) {
      const from = y+d, i = from*s.cols+x;
      if (from >= top && from < end) { s.ch[y*s.cols+x] = was.ch[i]; s.fg[y*s.cols+x] = was.fg[i]; s.bg[y*s.cols+x] = was.bg[i]; s.at[y*s.cols+x] = was.at[i]; }
      else if (r() < .7) cell(x,y,palette); else s.set(x,y,' ');
    }
    // Something else often changes in the same update.
    for (let k = r() < .5 ? n(6) : 0; k--;) cell(n(s.cols),n(s.rows));
    if (r() < .1) s.put(n(s.cols),n(s.rows),'日本 語',{fg:12});
    // Copied cells can split a wide character. Drawing never does.
    for (let i = 0; i < s.ch.length; i++) {
      const wide = charWidth(s.ch[i] || ' ') === 2;
      if (wide && (i%s.cols === s.cols-1 || s.ch[i+1] !== '')) s.ch[i] = ' ';
      else if (wide) i++;
      else if (s.ch[i] === '') s.ch[i] = ' ';
    }
    r() < .2 ? s.hideCursor() : s.showCursor(n(s.cols),n(s.rows));
    session.flush();
    if (step%3 === 0 && !client.picture) throw Error(`no picture, seed ${seed} step ${step} ${JSON.stringify(clientDiagnostics(session).effective.scene)}`);
    if (step%3 === 0) assert.ok(Buffer.from(client.picture.buffer,client.picture.byteOffset,client.picture.byteLength).equals(Buffer.from((await fresh(s)).buffer)),`seed ${seed} step ${step}`);
  }
  assert.equal(client.texts ?? 0,0);
  session.close();
}

test('scrolled text always matches a complete redraw', async () => {
  for (const seed of (process.env.SEEDS ? Array.from({length:+process.env.SEEDS},(_,i) => i+1) : [1,2,3])) await scrolling(seed,240);
  await scrolling(9,120,{cols:120,rows:36});
});

test('a new chat line sends that line, not the screen', async () => {
  const {client,session} = await open({cols:100,rows:30}), s = session.screen;
  const words = 'night door crawl floor packet pixel line scroll ansi art scene remember when dialing late coffee'.split(' ');
  const r = random(3), log = [], say = () => log.push(Array.from({length:9},() => words[Math.floor(r()*words.length)]).join(' '));
  const show = () => { s.clear(); log.slice(-26).forEach((t,y) => s.put(1,y+2,t,{fg:t.length%2 ? 7 : 12})); for (let y = 0; y < 26; y++) s.put(78,y+2,'│ Caller'+y,{fg:10}); session.flush(); };
  session.flush();
  await settle();
  for (let i = 0; i < 40; i++) say();
  show(); say(); show();
  const before = client.bytes.frame;
  for (let i = 0; i < 20; i++) { say(); show(); }
  const each = (client.bytes.frame-before)/20;
  assert.ok(each < 450,'bytes per line '+each);
  assert.deepEqual([...client.picture],[...await fresh(s)]);
  session.close();
});
