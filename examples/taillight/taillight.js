// Taillight: a pattern tracker on TAF 1.1.
//
// The loop below shows the 1.1 pieces working together. createRegions repaints
// only what changed, createDispatchBudget keeps a held key from starving other
// callers, and createAnimationClock lets the idle scenery rest while you type.
import { createAnimationClock, createDispatchBudget, createElement as h, createRegions, confirm } from '@lowtolerance/taf';
import { hex, lerpColor } from '@lowtolerance/taf/term/screen';
import { CHANNELS, OFF, locate, rowSeconds } from './engine.js';
import { EFFECTS, blankPattern, cell, demo, isBlank, noteName, pack, unpack } from './song.js';
import { drive, makeFrame } from './scene.js';
import { helpPanel, ink, instrumentPanel, songPanel, theme } from './panels.js';

const LOWER = 'zsxdcvgbhnjm', UPPER = 'q2w3er5t6y7ui9o0p';
const WIDTH = 9, GUTTER = 3;                // "D-21F H4" plus a space
const COLUMN = [0,3,4,6,7];                 // note, instrument, volume, effect, amount
const channelInk = ['e8574a','ffb37a','ffd08a','fff0c4','8fd3cb','f08a9b','c9a0dc','a9b6d6'].map(hex);
const STRINGS = [64,59,55,50,45,40];
const mod = (n,m) => ((n%m)+m)%m;

/** A silent backend with a real clock. Suits remote callers and tests. */
export function silentAudio(now = () => performance.now()) {
  let from, song, start;
  return {
    label:'silent',
    play(s,f) { song = s; from = f; start = now(); },
    stop() { from = undefined; },
    position() { return from ? locate(song,from,(now()-start)/1000) : null; },
    note() {}, update() {}, close() {},
  };
}

export async function taillight(ui) {
  const audio = ui.services.audio ?? silentAudio();
  const {store, exporter} = ui.services;
  let song = demo(), saved = true;
  let message = 'Enter plays.  Space edits.  F1 for keys', until = Infinity;
  try { const data = await store?.load(); if (data) song = unpack(data); }
  catch { message = 'The saved song could not be read, so this is the demo'; }

  const now = () => performance.now();
  const cur = {ch:4, col:0, row:0};
  let order = 0, edit = false, octave = 4, skip = 1, mode = 'road', loop = 'song';
  let stale = true, present = new Set(), clip, tag, tagTime = 0, busy = false, exiting = false;
  const mute = new Array(CHANNELS).fill(false), undo = [], redo = [];
  const clock = createAnimationClock({quietMs:700}), budget = createDispatchBudget({maxKeysPerTurn:12,maxTurnMs:8});
  let gridFrame, sceneFrame, heads = {travel:0, sky:song.order[0].sky, lastSky:song.order[0].sky, blend:1, sign:1}, played = -1;

  const pattern = (at = order) => song.patterns[song.order[at].p];
  const say = text => { message = text; until = now()+3500; touch('foot'); };
  const snapshot = () => JSON.stringify(pack(song));

  // One undo step per edit. Repeated turns of the same knob share a step.
  const state = {
    audio, get song() { return song; }, get order() { return order; }, jam:62, inst:3,
    mark(name) {
      if (name && name === tag && now()-tagTime < 1200) { tagTime = now(); return; }
      tag = name; tagTime = now();
      undo.push(snapshot()); redo.length = 0;
      if (undo.length > 100) undo.shift();
    },
    changed(restart) {
      saved = false;
      order = Math.min(order,song.order.length-1);
      if (restart && audio.position()) play(loop);
      else audio.update(song);
    },
    goTo(at) { order = at; cur.row = 0; if (audio.position()) play(loop); },
  };
  function travel(from, to, word) {
    if (!from.length) return say('Nothing to '+word);
    to.push(snapshot());
    Object.assign(song,unpack(JSON.parse(from.pop())));
    tag = undefined;
    state.changed(true);
    say(word === 'undo' ? 'Undone' : 'Redone');
  }
  function play(kind = 'song', at = {order,row:cur.row}) {
    loop = kind;
    order = Math.min(at.order,song.order.length-1);
    audio.play(song,{order,row:kind === 'pattern' ? 0 : Math.min(at.row,pattern().rows-1),loop:kind});
    played = -1;
  }
  function stop() { audio.stop(); played = -1; }

  // ── Drawing ───────────────────────────────────────────────────────────────
  const sceneHeight = rows => mode === 'off' ? 0 : mode === 'neck' ? (rows >= 22 ? 8 : 0)
    : rows >= 36 ? 14 : rows >= 30 ? 11 : rows >= 24 ? 8 : rows >= 19 ? 6 : 0;
  const shown = () => Math.max(1,Math.min(CHANNELS,Math.floor((ui.cols-GUTTER)/WIDTH)));
  let first = 0;
  function scroll() {
    const n = shown();
    first = Math.max(0,Math.min(CHANNELS-n,cur.ch < first ? cur.ch : cur.ch >= first+n ? cur.ch-n+1 : first));
    return {n, left:GUTTER+Math.max(0,Math.floor((ui.cols-GUTTER-n*WIDTH)/2))};
  }

  const tiny = () => ui.cols < 24 || ui.rows < 8;
  // A resize replaces every region, so ask only for ones that exist.
  const touch = (...ids) => { if (!stale) for (const id of ids) if (present.has(id)) regions.invalidate(id); };
  const relayout = () => { stale = true; regions.invalidate(); };
  function render() {
    if (!regions.render(ui.screen)) return;
    stale = false;
    if (!tiny()) names();
    ui.screen.hideCursor();
    ui.flush();
  }
  const regions = createRegions((cols,rows) => {
    present = new Set();
    if (tiny()) return {note:{x:0,y:0,w:cols,h:rows,build:() => h('text',{fg:ink.lamp},'Enlarge the window')}};
    const top = sceneHeight(rows), out = {};
    if (top) {
      sceneFrame = makeFrame(cols,top);
      out.scene = {x:0,y:0,w:cols,h:top,build:() => h('surface',{frame:mode === 'neck' ? neck() : drive(sceneFrame,heads)})};
    }
    out.head = {x:0,y:top,w:cols,h:2,build:head};
    const gridRows = Math.max(1,rows-top-3);
    gridFrame = makeFrame(cols,gridRows);
    out.grid = {x:0,y:top+2,w:cols,h:gridRows,build:grid};
    out.foot = {x:0,y:rows-1,w:cols,h:1,build:foot};
    present = new Set(Object.keys(out));
    return out;
  });

  function head() {
    const item = song.order[order], on = !!audio.position(), wide = ui.cols >= 64;
    const status = (busy ? audio.status ?? 'Rendering' : on ? (loop === 'pattern' ? '∞ ' : '► ') : '■ ')+
      (busy ? '' : (order+1)+'/'+song.order.length+' '+item.name);
    const tempo = song.bpm+(wide ? ' BPM' : '');
    return [h('status',{bg:ink.black}),
      h('row',{h:1,bg:ink.black,gap:1},
        h('text',{fg:ink.red,at:1},' ●'), h('text',{grow:1,fg:ink.text,at:1,overflow:'ellipsis'},song.title+(saved ? '' : ' *')),
        h('text',{fg:on ? ink.lamp : ink.soft},status), h('text',{fg:ink.soft},tempo+' '))];
  }
  function grid() {
    const f = gridFrame, p = pattern(), near = [mod(order-1,song.order.length),mod(order+1,song.order.length)], {n,left} = scroll(), middle = Math.floor((f.rows-1)/2);
    f.clear({bg:ink.bg});
    for (let y = 0; y < f.rows; y++) {
      let r = cur.row+y-middle, tracks = p.tracks;
      // The neighbouring sections show through, faded, past either end.
      const ghost = r < 0 || r >= p.rows;
      if (ghost) {
        const other = loop === 'pattern' && audio.position() ? p : pattern(near[r < 0 ? 0 : 1]);
        r = r < 0 ? r+other.rows : r-p.rows;
        if (r < 0 || r >= other.rows) continue;
        tracks = other.tracks;
      }
      const here = y === middle, bg = here ? ink.now : ghost ? ink.black : r%16 === 0 ? ink.bar : r%4 === 0 ? ink.beat : ink.bg;
      f.fill(0,y,f.cols,1,' ',{bg});
      f.put(left-GUTTER,y,String(r).padStart(2,'0'),{fg:here ? ink.lamp : r%4 ? ink.faint : ink.dim,bg});
      for (let k = 0; k < n; k++) {
        const ch = first+k, x = left+k*WIDTH, c = tracks[ch][r], off = mute[ch];
        const tint = (color,amount = 0) => off ? ink.faint : lerpColor(color,bg,ghost ? .72 : amount);
        if (isBlank(c)) f.put(x,y,'····· ··',{fg:here ? ink.dim : ink.faint,bg});
        else {
          f.put(x,y,noteName(c.n),{fg:c.n > OFF ? tint(channelInk[ch]) : c.n ? tint(ink.soft) : ink.faint,bg});
          f.put(x+3,y,c.i || '·',{fg:c.i ? tint(ink.rose,.2) : ink.faint,bg});
          f.put(x+4,y,c.v === null ? '·' : c.v.toString(16).toUpperCase(),{fg:c.v === null ? ink.faint : tint(ink.lamp,.65-c.v/15*.6),bg});
          f.put(x+6,y,c.f ? c.f+c.a.toString(16).toUpperCase() : '··',{fg:c.f ? tint(ink.cool) : ink.faint,bg});
        }
        if (here && ch === cur.ch) {
          const size = cur.col ? 1 : 3, at = COLUMN[cur.col];
          for (let q = 0; q < size; q++) {
            const g = f.get(x+at+q,y);
            f.set(x+at+q,y,g.ch,ink.black,edit ? ink.red : ink.lamp);
          }
        }
      }
    }
    return h('surface',{frame:f});
  }
  function foot() {
    if (now() < until && message) return h('status',{bg:ink.beat,fg:ink.lamp},' '+message);
    const sounds = song.insts[state.inst], c = pattern().tracks[cur.ch][cur.row];
    const about = c?.f ? ({H:'Hammer-on',B:'Bend',V:'Vibrato',M:'Palm mute',N:'Harmonic',R:'Tremolo pick',D:'Delay',X:'Choke'})[c.f]+' '+c.a.toString(16).toUpperCase() : '';
    return [h('status',{bg:ink.beat}), h('row',{h:1,bg:ink.beat,gap:2},
      h('text',{fg:edit ? ink.black : ink.soft,bg:edit ? ink.red : ink.beat,at:1},edit ? ' EDIT ' : ' PLAY '),
      h('text',{fg:ink.text},'Oct '+octave), h('text',{fg:ink.rose},(state.inst+1)+' '+sounds.name),
      ui.cols >= 60 && h('text',{fg:ink.soft},'Skip '+skip), h('text',{fg:ink.cool,grow:1,align:'end',overflow:'clip'},about || (ui.cols >= 74 ? 'F1 Keys  F2 Sound  F3 Song  F7 View' : 'F1 Keys')), ' ')];
  }

  // Last note on each string channel at the current row, laid out in standard
  // tuning. Stopping on a row turns the display into a chord chart.
  function neck() {
    const f = sceneFrame, wood = hex('2b1716'), bg = ink.black, frets = 15;
    const step = Math.max(2,Math.floor((f.cols-6)/(frets+1))), left = Math.floor((f.cols-6-step*(frets+1))/2)+4;
    f.clear({bg});
    STRINGS.forEach((open,s) => {
      f.put(left-3,s+1,'eBGDAE'[s],{fg:ink.dim,bg});
      for (let x = 0; x <= frets*step+step-1; x++) {
        const nut = x < step;
        f.set(left+x,s+1,nut ? ' ' : (x-step)%step === step-1 ? '┼' : '─',hex('8b6a5c'),nut ? bg : wood);
      }
      f.set(left+step-1,s+1,'║',ink.soft,bg);
    });
    for (const n of [3,5,7,9,12,15]) f.put(left+n*step+Math.floor(step/2)-1,7,n === 12 ? '12' : String(n),{fg:ink.dim,bg});
    const taken = new Set(), notes = [];
    for (let ch = 0; ch < 6; ch++) {
      if (mute[ch]) continue;
      for (let r = cur.row, age = 0; r >= 0 && age < 16; r--, age++) {
        const c = pattern().tracks[ch][r];
        if (!c?.n) continue;
        if (c.n > OFF) notes.push({ch,n:c.n,age});
        break;
      }
    }
    for (const {ch,n,age} of notes.sort((a,b) => b.n-a.n)) {
      let pitch = n;
      while (pitch < 40) pitch += 12;
      while (pitch > 79) pitch -= 12;
      const spots = STRINGS.map((open,s) => ({s,fret:pitch-open})).filter(p => p.fret >= 0 && p.fret <= frets && !taken.has(p.s));
      const spot = spots.sort((a,b) => Math.abs(a.fret-4)-Math.abs(b.fret-4))[0];
      if (!spot) continue;
      taken.add(spot.s);
      const x = left+spot.fret*step+(spot.fret ? Math.floor(step/2)-1 : 0), color = lerpColor(channelInk[ch],wood,Math.min(.6,age*.05));
      f.put(x,spot.s+1,step > 3 ? noteName(n).slice(0,2).replace('-',' ') : '●',{fg:step > 3 ? ink.black : color,bg:step > 3 ? color : wood});
    }
    return f;
  }

  // The scene reads the pattern data, not the audio, so it stays in step on
  // every backend and costs nothing when a caller is not playing.
  const parts = {bass:[0,3.2],lead:[4,2.4],wall:[5,3],kick:[6,8],snare:[7,5]};
  function animate(pos) {
    const t = now(), step = rowSeconds(song), rowAt = pos ? cur.row+pos.frac : 0;
    if (pos) heads.travel = pos.count+pos.frac;
    for (const [name,[ch,fall]] of Object.entries(parts)) {
      let level = 0;
      if (pos && !mute[ch]) for (let r = cur.row; r >= Math.max(0,cur.row-12); r--) {
        const c = pattern().tracks[ch][r];
        if (c?.n > OFF && (name !== 'snare' || c.i === 8)) { level = (c.v ?? 12)/15*Math.exp(-(rowAt-r)*step*fall); break; }
      }
      heads[name] = level;
    }
    heads.drift = clock.time()/1000;
    const {sky} = song.order[order];
    if (sky !== heads.sky) { Object.assign(heads,{lastSky:heads.sky,sky,blend:0,since:t}); }
    if (heads.blend < 1) heads.blend = Math.min(1,(t-heads.since)/1800);
    heads.sign = pos ? Math.min(1,rowAt/20) : 1;
    heads.name = song.order[order].name;
  }

  // ── Editing ───────────────────────────────────────────────────────────────
  const at = () => pattern().tracks[cur.ch];
  function write(change, advance = true) {
    const p = pattern();
    state.mark();
    const next = {...(at()[cur.row] ?? cell())};
    Object.assign(next,change);
    at()[cur.row] = isBlank(next) ? null : next;
    state.changed();
    if (advance && !audio.position()) cur.row = mod(cur.row+skip,p.rows);
  }
  function typeNote(n) {
    if (n < 24 || n > 96) return;
    state.jam = n;
    audio.note(state.inst,n,.85,song);
    if (edit) write({n,i:state.inst+1,v:at()[cur.row]?.v ?? 12});
  }
  function hexEntry(ch) {
    const digit = parseInt(ch,16);
    if (cur.col === 1 && digit >= 1 && digit <= 9) { state.inst = digit-1; write({i:digit}); return true; }
    if (cur.col === 2 && digit >= 0) { write({v:digit}); return true; }
    if (cur.col === 3 && EFFECTS.includes(ch.toUpperCase())) { write({f:ch.toUpperCase()},false); cur.col = 4; return true; }
    if (cur.col === 4 && digit >= 0) {
      if (!at()[cur.row]?.f) { say('Pick a technique letter first: '+[...EFFECTS].join(' ')); return true; }
      write({a:digit}); cur.col = 3; return true;
    }
    return false;
  }
  function transpose(by) {
    state.mark('transpose'+by+cur.ch);
    pattern().tracks[cur.ch] = at().map(c => c?.n > OFF ? {...c,n:Math.max(24,Math.min(96,c.n+by))} : c);
    state.changed();
    say(song.channels[cur.ch]+(by > 0 ? ' up' : ' down')+' a semitone');
  }
  async function open(panel) {
    if (tiny()) return;
    await ui.push(panel);
    relayout();
  }
  const move = channels => { cur.ch = mod(cur.ch+channels,CHANNELS); };

  async function command(key) {
    const {name, ch = ''} = key, p = pattern(), playing = !!audio.position();
    if (key.ctrl) {
      if (name === 's') {
        try { say(store ? 'Saved to '+await store.save(pack(song)) : 'Saving is off for this session'); saved = !!store || saved; }
        catch { say('Could not save. Check that the folder is writable'); }
      } else if (name === 'z') travel(undo,redo,'undo');
      else if (name === 'y') travel(redo,undo,'redo');
      else if (name === 'u') transpose(1);
      else if (name === 'd') transpose(-1);
      else if (name === 'k') { clip = structuredClone(at()); say('Copied '+song.channels[cur.ch]); }
      else if (name === 'p') {
        if (!clip) return say('Copy a channel first with Ctrl+K');
        state.mark();
        p.tracks[cur.ch] = Array.from({length:p.rows},(_,i) => structuredClone(clip[i] ?? null));
        state.changed();
        say('Pasted into '+song.channels[cur.ch]);
      } else if (name === 'e') {
        if (!exporter) return say('WAV export is off for this session');
        say('Rendering the WAV…');
        exporter(song).then(text => say(text),() => say('The WAV was not saved'));
      }
      return;
    }
    switch (name) {
      case 'escape':
        if (edit) { edit = false; return; }
        if (saved || await confirm(ui,'Leave without saving your changes?',{title:'Taillight',theme})) exiting = true;
        relayout();
        return;
      case 'up': if (!playing) cur.row = mod(cur.row-1,p.rows); return;
      case 'down': if (!playing) cur.row = mod(cur.row+1,p.rows); return;
      case 'pageup': if (!playing) cur.row = Math.max(0,cur.row-16); return;
      case 'pagedown': if (!playing) cur.row = Math.min(p.rows-1,cur.row+16); return;
      case 'home': if (!playing) cur.row = 0; return;
      case 'end': if (!playing) cur.row = p.rows-1; return;
      case 'left': if (--cur.col < 0) { cur.col = 4; move(-1); } return;
      case 'right': if (++cur.col > 4) { cur.col = 0; move(1); } return;
      case 'tab': cur.col = 0; return move(1);
      case 'backtab': cur.col = 0; return move(-1);
      case 'enter': return playing ? stop() : play('song');
      case 'f1': return open(helpPanel());
      case 'f2': return open(instrumentPanel(state));
      case 'f3': return open(songPanel(state));
      case 'f4': toggleMute(cur.ch); return;
      case 'f5': return play('song',{order:0,row:0});
      case 'f6': return play('pattern');
      case 'f7': mode = {road:'neck',neck:'off',off:'road'}[mode]; relayout(); return;
      case 'delete': case 'backspace':
        if (edit) { if (at()[cur.row]) write({n:0,i:0,v:null,f:'',a:0}); else if (!playing) cur.row = mod(cur.row+skip,p.rows); }
        else say('Press Space to edit first');
        return;
      case 'pointer': return pointer(key);
      case 'note': // a host's on-screen keyboard, in semitones above this octave's C
        if (Number.isInteger(key.n)) { cur.col = 0; typeNote(12*(octave+1)+key.n); }
        return;
    }
    if (name !== 'char') return;
    if (ch === ' ') { edit = !edit; return; }
    if (edit && cur.col && hexEntry(ch)) return;
    if (ch === '[' || ch === ']') {
      const next = mod(order+(ch === ']' ? 1 : -1),song.order.length);
      if (playing) play(loop,{order:next,row:0}); else { order = next; cur.row = Math.min(cur.row,pattern().rows-1); }
    } else if (ch === '-') octave = Math.max(1,octave-1);
    else if (ch === '=' || ch === '+') octave = Math.min(6,octave+1);
    else if (ch === '<' || ch === '>') { state.inst = mod(state.inst+(ch === '>' ? 1 : -1),9); say('Instrument '+(state.inst+1)+'  '+song.insts[state.inst].name); }
    else if (ch === '(' || ch === ')') skip = Math.max(0,Math.min(8,skip+(ch === ')' ? 1 : -1)));
    else if (ch === '1') { if (edit) write({n:OFF,i:0,v:null}); }
    else if (ch === '.') return command({name:'delete'});
    else {
      const low = LOWER.indexOf(ch.toLowerCase()), high = UPPER.indexOf(ch.toLowerCase());
      if (low >= 0) typeNote(12*(octave+1)+low);
      else if (high >= 0) typeNote(12*(octave+2)+high);
    }
  }
  function toggleMute(ch) {
    mute[ch] = !mute[ch];
    audio.mute?.(mute);
    say(song.channels[ch]+(mute[ch] ? ' muted' : ' on')+(audio.live === false && audio.position() ? ' from the next play' : ''));
  }
  // Hosts may post {name:'pointer', x, y} in cells for mouse or touch.
  function pointer({x,y}) {
    if (tiny()) return;
    const top = sceneHeight(ui.rows), {left,n} = scroll(), k = Math.floor((x-left)/WIDTH);
    if (!Number.isInteger(x) || !Number.isInteger(y)) return;
    if (y < top) { mode = mode === 'road' ? 'neck' : 'road'; relayout(); return; }
    if (x < left || k >= n || y >= ui.rows-1 || y === top) return;
    if (y === top+1) return toggleMute(first+k);
    cur.ch = first+k;
    cur.col = Math.max(0,COLUMN.findLastIndex(c => x-left-k*WIDTH >= c));
    if (!audio.position()) cur.row = Math.max(0,Math.min(pattern().rows-1,cur.row+y-(top+2)-Math.floor((ui.rows-top-4)/2)));
  }

  // ── Loop ──────────────────────────────────────────────────────────────────
  // Channel names double as meters, on the header's second line.
  const names = () => {
    const y = sceneHeight(ui.rows)+1, {n,left} = scroll(), s = ui.screen;
    if (y >= ui.rows-1) return;
    s.fill(0,y,ui.cols,1,' ',{bg:ink.black});
    const pos = audio.position();
    for (let k = 0; k < n; k++) {
      const ch = first+k;
      let level = 0;
      if (pos && !mute[ch]) for (let r = cur.row; r >= Math.max(0,cur.row-10); r--) {
        const c = pattern().tracks[ch][r];
        if (c?.n > OFF) { level = (c.v ?? 12)/15*Math.exp(-(cur.row+pos.frac-r)*.32); break; }
      }
      const label = song.channels[ch].padEnd(8), lit = Math.round(level*8);
      for (let q = 0; q < 8; q++) s.set(left+k*WIDTH+q,y,label[q],
        mute[ch] ? ink.faint : q < lit ? ink.black : ch === cur.ch ? ink.text : channelInk[ch],q < lit ? channelInk[ch] : ink.black,mute[ch] ? 2 : 1);
    }
  };

  let nextScene = 0;
  try {
    while (!exiting) {
      const t = now(), pos = audio.position();
      if (busy !== !!audio.status) busy = !!audio.status;
      if (pos) {
        order = pos.order;
        if (pos.count !== played) { cur.row = pos.row; played = pos.count; touch('grid'); }
      }
      // Scenery has its own deadline. A burst of typing cannot hold it back,
      // and it cannot hold back typing.
      if (t >= nextScene) {
        if (!tiny() && sceneHeight(ui.rows)) { animate(pos); touch('scene'); }
        touch('head');
        if (until !== Infinity && t >= until && message) { message = ''; touch('foot'); }
        nextScene = t+(pos ? 66 : mode === 'road' ? Math.max(180,clock.remaining()) : 400);
      }
      render();

      const wait = Math.max(1,Math.ceil(Math.min(nextScene-now(),pos ? (1-pos.frac)*rowSeconds(song)*1000+2 : 1e4)));
      let key = await ui.key(wait);
      if (!key) continue;
      budget.begin();
      while (key) {
        if (key.name === 'resize') relayout();
        else {
          clock.input();
          if (until === Infinity) until = 0, message = '';
          await command(key);
          touch('grid','head','foot');
        }
        const spent = budget.spent();
        if (exiting || !ui.inputPending) break;
        if (spent) {
          render();
          // Yield to I/O without paying a Windows timer tick for each batch.
          await new Promise(done => setImmediate(done));
          budget.begin();
        }
        key = await ui.key(0);
      }
    }
  } finally { audio.close(); }
}
