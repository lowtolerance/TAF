// Render by instruction. The client keeps the picture, the letters it has seen
// and a map of the screen. Each flush sends changed cells as tile numbers, then
// asks for those rows to be drawn again over new background rectangles.
import {Encoder, quantize} from '../../packages/taf-rbi/encoder.mjs';
import * as terminal from '../../packages/taf-rbi/transport.mjs';
import {randomInt} from 'node:crypto';
import {PALETTE16} from './caps.js';
import {indexedRGB} from './palette.js';
import {RIGHT, loadWideFont, rbiFont, styled, wideFontReady} from './rbi-font.js';
import {BOLD, DIM, ITALIC, REVERSE, UNDERLINE} from './screen.js';

// Relay stops a frame that takes too long, so a large change goes out in parts.
const PIXELS = 200000;
const SLOTS = 4096, LOOKS = 16, GROUPS = 512;
// What Relay accepts on its own, and what a client with VIEW1 accepts.
const SMALL = 524288, LARGE = 2359296;
const REST = 1000;
const STYLE = BOLD|ITALIC;

// The client maps numbers to colors with a table it gets once. Forty steps per
// channel, closer together in the dark, where rounding would show as a tint.
const LEVELS = Array.from({length:40},(_,i) => Math.round(255*(i/39)**1.5));
const STEP = Uint8Array.from({length:256},(_,v) => LEVELS.reduce((best,n,i) => Math.abs(n-v) < Math.abs(LEVELS[best]-v) ? i : best,0));
const CUBE = Array.from({length:64000},(_,i) => LEVELS[(i/1600)|0]<<16 | LEVELS[((i/40)|0)%40]<<8 | LEVELS[i%40]);
const EXACT = 1536;

/** A table that holds the colors already on a screen exactly. */
function colorTable(screen) {
  const exact = new Map([[0,0]]), table = CUBE.slice();
  const add = c => {
    if (exact.has(c) || exact.size > EXACT) return;
    exact.set(c,table.push(c)-1);
  };
  for (const [r,g,b] of PALETTE16) add(r<<16 | g<<8 | b);
  for (const plane of [screen.bg,screen.fg]) for (const c of plane) if (c >= 0) add(indexedRGB(c,PALETTE16) & 0xffffff);
  const pack = c => exact.get(c) ?? STEP[c>>16&255]*1600+STEP[c>>8&255]*40+STEP[c&255];
  return {table,pack,color:(c,fallback) => pack(c < 0 ? fallback : indexedRGB(c,PALETTE16) & 0xffffff),
    halfway:(a,b) => pack(((table[a] >> 1) & 0x7f7f7f)+((table[b] >> 1) & 0x7f7f7f))};
}
const INK = 0xaaaaaa, PAPER = 0;

/** Join equal neighbors into rectangles. cells holds [x, y, color, width] in reading order. */
function rectangles(cells) {
  const open = new Map(), out = [];
  let last;
  const close = run => {
    const key = run.x+','+run.w+','+run.c, above = open.get(key);
    if (above && above.y+above.h === run.y) above.h++;
    else { open.set(key,run); out.push(run); }
  };
  for (const [x,y,c,w = 1] of cells) {
    if (last && last.y === y && last.c === c && last.x+last.w === x) { last.w += w; continue; }
    if (last) close(last);
    last = {x,y,w,h:1,c};
  }
  if (last) close(last);
  return out;
}

/**
 * One picture per caller. The session owns the transport and the text screen.
 * frame() answers with bytes, possibly none. Undefined means the picture is not
 * ready, and false means this screen needs text.
 */
export function rbiSurface({timeoutMs = 4000, view = false, limit = view ? LARGE : SMALL} = {}) {
  let state = 'idle', id = 0, sequence = 0, encoder, font, size = '', tries = 0, timer, hooks;
  // Maps per layer, for rows with more than sixteen letter colors. And when a rest began.
  let PASSES = 1, rested = 0, holds = 0;
  // What the client holds: the screen it shows, its maps, letters and color groups.
  let seen, front, zone, places, recipes, maps, slots, groups, shapes = new Map(), TABLE, color, halfway;
  const counters = {setups:0,frames:0,packets:0,bytes:0,resets:0};

  const count = text => {
    const bytes = Buffer.from(text,'latin1');
    counters.bytes += bytes.length;
    return bytes;
  };
  const wait = (ms,run) => {
    hooks.clock.clearTimeout(timer);
    timer = hooks.clock.setTimeout(run,ms);
    timer?.unref?.();
  };
  function drop(next = 'idle') {
    hooks?.clock.clearTimeout(timer);
    state = next;
    encoder = seen = front = zone = places = recipes = maps = slots = groups = undefined;
  }

  /** Reduce a screen to letters, colors and the drawings that still show. */
  function read(screen, drawings) {
    const {cols,rows,ch,fg,bg,at,cursor} = screen, n = cols*rows;
    const now = {ch:new Array(n),fg:new Uint16Array(n),bg:new Uint16Array(n),at:new Uint8Array(n),late:new Uint8Array(n),art:new Map()};
    const caret = cursor.visible ? cursor.y*cols+cursor.x : -1;
    // A row whose cells are what they were last time keeps its old reading.
    const still = now.still = new Uint8Array(rows);
    if (front && seen && !drawings.length && !front.art.size) for (let y = 0; y < rows; y++) {
      const from = y*cols, to = from+cols;
      if (caret !== seen.caret && ((caret >= from && caret < to) || (seen.caret >= from && seen.caret < to))) continue;
      let i = from;
      while (i < to && ch[i] === seen.ch[i] && fg[i] === seen.fg[i] && bg[i] === seen.bg[i] && at[i] === seen.at[i]) i++;
      if (i < to) continue;
      still[y] = 1;
      for (i = from; i < to; i++) now.ch[i] = front.ch[i];
      for (const k of ['fg','bg','at','late']) now[k].set(front[k].subarray(from,to),from);
    }
    seen ??= {ch:new Array(n),fg:new Int32Array(n),bg:new Int32Array(n),at:new Uint8Array(n)};
    for (let y = 0; y < rows; y++) if (!still[y]) for (let i = y*cols; i < (y+1)*cols; i++) seen.ch[i] = ch[i];
    seen.fg.set(fg); seen.bg.set(bg); seen.at.set(at); seen.caret = caret;
    const put = (i,glyph,f,b,a) => {
      const line = a & UNDERLINE;
      if (glyph === '█') { glyph = ' '; b = f; }
      now.ch[i] = glyph;
      now.bg[i] = b;
      now.fg[i] = glyph === ' ' && !line ? b : f;
      now.at[i] = glyph === ' ' ? line : a & (STYLE|UNDERLINE);
    };
    for (let i = 0; i < n; i++) {
      if (still[(i/cols)|0]) { i += cols-1; continue; }
      let f = color(fg[i],INK), b = color(bg[i],PAPER), c = ch[i] || ' ';
      // A wide character fills two cells, each with half of its picture.
      if (i%cols && ch[i] === '' && ch[i-1]) c = 'R'+RIGHT+ch[i-1];
      else if (c !== ' ' && i%cols < cols-1 && ch[i+1] === '') c = 'L'+RIGHT+c;
      if (at[i] & DIM) f = halfway(f,b);
      if (!(at[i] & REVERSE) !== (i !== caret)) [f,b] = [b,f];
      put(i,c,f,b,at[i]);
    }
    // A drawing stands in for its own cells. Anything painted over it stays on top.
    for (const {x:left,y:top,cells,base,ops} of drawings) {
      const own = new Map();
      let shows = false;
      for (let y = 0; y < cells.rows; y++) for (let x = 0; x < cells.cols; x++) {
        const X = left+x, Y = top+y, i = Y*cols+X, j = y*cells.cols+x;
        if (X < 0 || Y < 0 || X >= cols || Y >= rows || i === caret) continue;
        if (ch[i] !== cells.ch[j] || fg[i] !== cells.fg[j] || bg[i] !== cells.bg[j] || at[i] !== cells.at[j]) continue;
        own.set(i,j);
        shows ||= base.ch[j] !== cells.ch[j];
      }
      if (!shows) continue;
      const region = {left:Math.max(0,left),top:Math.max(0,top),right:Math.min(cols,left+cells.cols),bottom:Math.min(rows,top+cells.rows),
        x:left,y:top,cols:cells.cols,rows:cells.rows,ops,own};
      for (let y = region.top; y < region.bottom; y++) for (let x = region.left; x < region.right; x++) {
        const i = y*cols+x, j = own.get(i);
        if (j === undefined) now.late[i] = 1;
        else if (base.ch[j] !== cells.ch[j]) put(i,base.ch[j] || ' ',color(base.fg[j],INK),color(base.bg[j],PAPER),base.at[j]);
      }
      now.art.set([left,top,cells.cols,cells.rows,JSON.stringify(ops),...own.keys()].join(),region);
    }
    return now;
  }

  /** The letter's tile number. Sends artwork the first time it appears. */
  function slotOf(glyph, at, fresh) {
    const key = glyph+(at & STYLE);
    let slot = slots.get(key);
    if (slot === undefined) {
      const rows = font.glyph(glyph);
      if (!rows || slots.size >= SLOTS-1) return;
      slots.set(key,slot = slots.size+1);
      fresh.push(styled(rows,at,font));
    }
    return slot;
  }
  // Sixteen letter colors share a group. Prefer one that already has them all.
  function groupOf(colors, busy, edits, last) {
    const missing = g => colors.filter(c => !g.has(c)).length;
    let pick;
    // A row that moved keeps its colors' numbers if they are all still there.
    if (last !== undefined && !missing(groups[last])) { busy.add(last); return last; }
    for (const [i,g] of groups.entries()) {
      const m = missing(g);
      if (!m) { pick = i; break; }
      if (g.size+m <= LOOKS && pick === undefined) pick = i;
    }
    if (pick === undefined) {
      pick = groups.length < GROUPS ? groups.push(new Map())-1 : groups.findIndex((_,i) => !busy.has(i));
      if (pick < 0) return;
      groups[pick].clear();
      groups[pick].turn = (groups[pick].turn ?? 0)+1;
    }
    busy.add(pick);
    for (const c of colors) if (!groups[pick].has(c)) {
      const look = groups[pick].size;
      groups[pick].set(c,look);
      edits.push({k:'palette',at:(pick*LOOKS+look)*2+1,data:[c]});
    }
    return pick;
  }

  function nearest(c, used) {
    const a = TABLE[c];
    let best = used[0], least = Infinity;
    for (const u of used) {
      const b = TABLE[u], d = ((a>>16)-(b>>16))**2+((a>>8&255)-(b>>8&255))**2+((a&255)-(b&255))**2;
      if (d < least) { least = d; best = u; }
    }
    return best;
  }
  /** A block character as one or two rectangles, or undefined for anything finer. */
  function chips(glyph) {
    const code = glyph.length === 1 ? glyph.charCodeAt(0) : 0;
    if (code < 0x2580 || code > 0x259f) return;
    if (!shapes.has(glyph)) {
      const cells = [];
      font.glyph(glyph).forEach((bits,y) => { for (let x = 0; x < 8; x++) if (bits >> (7-x) & 1) cells.push([x,y,0]); });
      const list = rectangles(cells);
      shapes.set(glyph,list.length < 3 ? list : undefined);
    }
    return shapes.get(glyph);
  }
  const drawable = ({ch,cols}) => ch.every((c,i) => !c || c === ' ' ||
    font.glyph(i%cols < cols-1 && ch[i+1] === '' ? 'L'+RIGHT+c : c));

  /**
   * Text that moved up or down inside a rectangle, with everything beside it
   * standing still. Returns the distance, the columns and the rows, or undefined.
   */
  function scrolled(now, cols, rows) {
    const was = front, first = new Int16Array(rows).fill(-1), last = new Int16Array(rows), changed = [];
    const same = (i,j) => now.ch[i] === was.ch[j] && now.fg[i] === was.fg[j] && now.bg[i] === was.bg[j] && now.at[i] === was.at[j];
    for (let y = 0; y < rows; y++) {
      if (now.still[y]) continue;
      const from = y*cols;
      let a = 0, b = cols;
      while (a < cols && same(from+a,from+a)) a++;
      if (a === cols) continue;
      while (same(from+b-1,from+b-1)) b--;
      first[y] = a; last[y] = b;
      changed.push(y);
    }
    if (changed.length < 3) return;
    const fits = (y,d,a,b) => {
      if (y+d < 0 || y+d >= rows) return false;
      for (let x = a; x < b; x++) if (!same(y*cols+x,(y+d)*cols+x)) return false;
      return true;
    };
    // Three rows are enough to name the likely distances.
    const votes = new Map();
    for (const k of [1,2,3]) {
      const y = changed[(changed.length*k/4)|0];
      for (let d = -y; d < rows-y; d++) if (d && fits(y,d,first[y],last[y])) votes.set(d,(votes.get(d) ?? 0)+1);
    }
    let best, most = 2;
    for (const [d] of [...votes].sort((a,b) => b[1]-a[1] || Math.abs(a[0])-Math.abs(b[0])).slice(0,3)) {
      const moved = changed.filter(y => fits(y,d,first[y],last[y]));
      if (moved.length > most) { most = moved.length; best = {d,moved}; }
    }
    if (!best || best.moved.length*2 < changed.length) return;
    // Every moved row leaves some choice of edges. Keep the edges in use if they still do.
    const {d,moved} = best;
    let left = 0, right = cols, inner = cols, outer = 0;
    for (const y of moved) {
      let a = first[y], b = last[y];
      inner = Math.min(inner,a); outer = Math.max(outer,b);
      while (a > left && same(y*cols+a-1,(y+d)*cols+a-1)) a--;
      while (b < right && same(y*cols+b,(y+d)*cols+b)) b++;
      left = Math.max(left,a); right = Math.min(right,b);
    }
    if (left > inner || right < outer) return;
    if (zone && zone.a >= left && zone.a <= inner && zone.b <= right && zone.b >= outer) ({a:left,b:right} = zone);
    const shift = new Uint8Array(rows);
    for (let y = 0; y < rows; y++) if (fits(y,d,left,right)) shift[y] = 1;
    return {d,a:left,b:right,shift};
  }
  /** Row y now shows what row y+d showed, so it takes over that row of the map. */
  function follow({d,shift}, rows) {
    for (let page = 0; page < PASSES; page++) if (maps[page]) {
      const old = places[page], next = new Uint16Array(rows), taken = new Uint8Array(rows), free = [];
      for (let y = 0; y < rows; y++) if (shift[y]) taken[next[y] = old[y+d]] = 1;
      for (let y = 0; y < rows; y++) if (!shift[y] && !taken[old[y]]) { taken[next[y] = old[y]] = 1; shift[y] = 2; }
      for (let r = 0; r < rows; r++) if (!taken[r]) free.push(r);
      for (let y = 0; y < rows; y++) if (!shift[y]) next[y] = free.pop();
      for (let y = 0; y < rows; y++) if (shift[y] === 2) shift[y] = 0;
      places[page] = next;
    }
    const old = recipes[0];
    // Rows that did not move lose their recipe, since their map row may have gone.
    recipes[0] = Array.from({length:rows},(_,y) => shift[y] ? old[y+d] : undefined);
  }

  /** Packet contents for what changed. Empty when nothing did, undefined when it cannot be shown. */
  function changes(screen, drawings) {
    const {cols,rows} = screen, {w,h} = font, n = cols*rows;
    const now = read(screen,drawings), dirty = new Uint8Array(n), lines = new Uint8Array(rows);
    let any = false;
    // Like text output, leave a color alone while it drifts less than the screen's tolerance.
    const tolerance = front && screen.tolerance || 0;
    const close = (a,b) => {
      if (a === b) return true;
      const p = TABLE[a], q = TABLE[b];
      return Math.abs((p>>16)-(q>>16)) <= tolerance && Math.abs((p>>8&255)-(q>>8&255)) <= tolerance && Math.abs((p&255)-(q&255)) <= tolerance;
    };
    const scroll = front && !now.art.size && !front.art.size ? scrolled(now,cols,rows) : undefined;
    if (scroll) { zone = {a:scroll.a,b:scroll.b}; follow(scroll,rows); }
    else if (now.art.size) zone = undefined;
    if (tolerance) for (let y = 0; y < rows; y++) {
      if (now.still[y]) continue;
      for (let x = 0; x < cols; x++) {
        if (scroll?.shift[y] && x === scroll.a) x = scroll.b;
        if (x >= cols) break;
        const i = y*cols+x;
        if (now.ch[i] === front.ch[i] && now.at[i] === front.at[i] && close(now.fg[i],front.fg[i]) && close(now.bg[i],front.bg[i])) {
          now.fg[i] = front.fg[i];
          now.bg[i] = front.bg[i];
        }
      }
    }
    const mark = i => { if (!dirty[i]) { dirty[i] = 1; lines[(i/cols)|0] = 1; any = true; } };
    for (let i = 0; i < n; i++) if (now.still[(i/cols)|0]) i += cols-1;
      else if (!front || now.ch[i] !== front.ch[i] || now.fg[i] !== front.fg[i] ||
        now.bg[i] !== front.bg[i] || now.at[i] !== front.at[i] || now.late[i] !== front.late[i]) mark(i);
    const cover = ({left,top,right,bottom}) => {
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) mark(y*cols+x);
    };
    for (const [key,region] of front?.art ?? []) if (!now.art.has(key)) cover(region);
    const redraw = new Set();
    for (const [key,region] of now.art) if (!front?.art.has(key)) { cover(region); redraw.add(region); }
    // Rows are drawn whole, so a change beside a drawing draws its strokes again.
    for (let again = true; again;) {
      again = false;
      for (const region of now.art.values()) if (!redraw.has(region) && lines.subarray(region.top,region.bottom).some(Boolean)) {
        cover(region);
        redraw.add(region);
        again = true;
      }
    }
    if (!any) return [];

    const parts = [], busy = new Set();
    let part, weight;
    const begin = () => { parts.push(part = {edits:[],ops:[]}); weight = 0; };
    begin();
    if (!front) part.edits.push({k:'bank',at:0,slot:0,n:SLOTS*2});
    for (const layer of redraw.size ? [0,1] : [0]) {
      let back = [], solid = [], text = [], rules = [], counted = 0;
      // One map row holds both halves of each letter, in two banks of tiles.
      const stamp = (page,group,y) => {
        for (const half of [0,1]) if (!half || h > 8)
          text.push(['plane',half*SLOTS,group*LOOKS*2,2,y*h+half*8,half ? (y+1)*h : y*h+Math.min(8,h),0,places[page][y]*8,page,1,1,0,1,0,0,0,0]);
        weight += cols*w*h;
      };
      const finish = () => {
        for (const r of rectangles(back)) part.ops.push(['rect',r.x*w,r.y*h,r.w*w,r.h*h,TABLE[r.c]]);
        part.ops.push(...solid,...text);
        for (const r of rectangles(rules)) for (let k = 1; k <= r.h; k++) part.ops.push(['rect',r.x*w,(r.y+k)*h-2,r.w*w,1,TABLE[r.c]]);
        back = []; solid = []; text = []; rules = []; counted = 0;
      };
      for (let y = 0; y < rows; y++) {
        if (!lines[y]) continue;
        const from = y*cols, most = PASSES*LOOKS;
        // What scrolls and what stands beside it live on different pages of the map.
        for (const side of !layer && zone ? [0,1] : [layer]) {
          const inside = zone && !layer ? (side ? x => x < zone.a || x >= zone.b : x => x >= zone.a && x < zone.b) : () => true;
          let drawn = false;
          for (let x = 0; !drawn && x < cols; x++) drawn = !!dirty[from+x] && inside(x);
          if (!drawn && zone && !layer) continue;
          const recipe = recipes[side][y];
          if (scroll && !side && scroll.shift[y] && recipe?.a === zone.a && recipe.b === zone.b && recipe.passes.every(p => groups[p.group].turn === p.turn)) {
            for (const [x,end,c] of recipe.back) back.push([x,y,c,end-x]);
            for (const {page,group} of recipe.passes) { busy.add(group); stamp(page,group,y); }
            continue;
          }
          drawn = false;
          const used = [], looks = new Map(), passes = [];
          let plain = true;
          // Art can color every cell. Past one set of letter colors, fill its blocks directly.
          const busyRow = new Set();
          for (let x = 0; x < cols && busyRow.size <= LOOKS; x++) if (now.late[from+x] === layer && now.ch[from+x] !== ' ' && inside(x)) busyRow.add(now.fg[from+x]);
          const block = busyRow.size > LOOKS ? i => now.at[i] & STYLE ? undefined : chips(now.ch[i]) : () => undefined;
          for (let x = 0; x < cols; x++) {
            const i = from+x;
            if (now.late[i] !== layer || !inside(x)) continue;
            if (dirty[i]) { back.push([x,y,now.bg[i]]); drawn = true; }
            if (now.at[i] & UNDERLINE) { plain = false; if (dirty[i]) rules.push([x,y,now.fg[i]]); }
            const filled = now.fg[i] !== now.bg[i] && block(i);
            if (filled) {
              plain = false;
              if (dirty[i]) for (const r of filled) solid.push(['rect',x*w+r.x,y*h+r.y,r.w,r.h,TABLE[now.fg[i]]]);
              continue;
            }
            if (now.ch[i] !== ' ' && now.fg[i] !== now.bg[i] && !looks.has(now.fg[i])) {
              // A rainbow wider than the maps shares its nearest colors.
              if (used.length >= most) now.fg[i] = nearest(now.fg[i],used);
              else { looks.set(now.fg[i],used.length); used.push(now.fg[i]); }
            }
          }
          for (let pass = 0; pass < PASSES; pass++) {
            const page = side*PASSES+pass, map = maps[page], some = used.slice(pass*LOOKS,(pass+1)*LOOKS);
            if (!some.length && !map) continue;
            const last = recipe?.passes.find(p => p.page === page && groups[p.group].turn === p.turn)?.group;
            let group = some.length ? groupOf(some,busy,part.edits,last) : 0;
            if (group === undefined) {
              // Every color group is in use. Draw what is ready, then they are free again.
              finish();
              begin();
              busy.clear();
              group = groupOf(some,busy,part.edits);
            }
            const fresh = [], first = slots.size+1;
            const store = map ?? (maps[page] = {cells:new Uint16Array(n),attrs:new Uint8Array(n)});
            const row = (places[page] ??= Uint16Array.from({length:rows},(_,i) => i))[y], to = row*cols;
            const cells = new Uint16Array(cols), attrs = store.attrs.slice(to,to+cols);
            for (let x = 0; some.length && x < cols; x++) {
              const i = from+x;
              if (now.late[i] !== layer || !inside(x) || now.ch[i] === ' ' || now.fg[i] === now.bg[i] || block(i) || ((looks.get(now.fg[i])/LOOKS)|0) !== pass) continue;
              const slot = slotOf(now.ch[i],now.at[i],fresh);
              if (slot === undefined) return;
              cells[x] = slot;
              attrs[x] = groups[group].get(now.fg[i]);
            }
            if (fresh.length) for (const half of [0,1]) part.edits.push({k:'tiles',at:half*SLOTS+first,
              data:fresh.map(rows => Uint8Array.from({length:64},(_,p) => (rows[half*8+(p >> 3)] ?? 0) >> (7-(p & 7)) & 1))});
            for (const [k,next] of [['cells',cells],['attrs',attrs]])
              for (const [x,end] of spans(store[k],next,to)) {
                part.edits.push({k,page,x,y:row,w:end-x,h:1,data:[...next.subarray(x,end)]});
                store[k].set(next.subarray(x,end),to+x);
              }
            if (!some.length || !drawn) continue;
            passes.push({page,group,turn:groups[group].turn});
            stamp(page,group,y);
          }
          if (!side && zone && plain) {
            const runs = [];
            for (let x = zone.a; x < zone.b; x++) {
              const c = now.bg[from+x], r = runs.at(-1);
              if (r && r[2] === c) r[1] = x+1; else runs.push([x,x+1,c]);
            }
            recipes[0][y] = {a:zone.a,b:zone.b,passes,back:runs};
          } else recipes[side][y] = undefined;
        }
        // A filled rectangle takes the client about as long as forty pixels of letters.
        weight += (back.length+solid.length+rules.length-counted)*40;
        counted = back.length+solid.length+rules.length;
        if (weight >= PIXELS) { finish(); begin(); }
      }
      finish();
      if (!layer) for (const region of redraw) for (const [op,cost] of strokes(region,w,h,c => TABLE[color(c,INK)])) {
        if (weight >= PIXELS) begin();
        part.ops.push(op);
        weight += cost;
      }
    }
    front = now;
    return parts.filter(p => p.ops.length || p.edits.length);
  }

  return {
    get mode() { return state === 'ready' ? 'rbi' : 'text'; },
    get state() { return state; },
    get held() { return holds > 0; },
    counters,
    open(given) { hooks = given; },

    /** Offer the picture after text has been shown. Returns bytes, or undefined. */
    offer(screen) {
      const {cols,rows} = screen;
      if (holds) return;
      if (state === 'resting') {
        // Come back once the screen can be drawn and nothing else has the display.
        const left = rested+REST-performance.now();
        if (left > 0) { wait(left+5,() => { if (state === 'resting') hooks.changed(); }); return; }
        if (!font || !drawable(screen)) return;
        state = 'idle';
      }
      if (state !== 'idle') return;
      font = rbiFont(cols,rows,limit);
      shapes.clear();
      if (!font) { state = 'off'; return; }
      size = cols+'x'+rows;
      PASSES = Math.max(1,Math.min(Math.ceil(cols/LOOKS),Math.floor(1048576/(cols*rows*2))));
      ({table:TABLE,color,halfway} = colorTable(screen));
      id = id ? id+1 : randomInt(1,1000);
      sequence = 0;
      state = 'waiting';
      counters.setups++;
      const wire = count(terminal.setup({size:[cols*font.w,rows*font.h],page:[cols,rows],pages:PASSES*2,block:1,depth:1,
        banks:SLOTS*2,palette:GROUPS*LOOKS*2,sprites:0,colors:TABLE},[],id)+(view ? '\x1b_RBI1;V;'+id+'\x1b\\' : ''));
      // Rare characters load while the client gets ready.
      if (!wideFontReady()) loadWideFont().then(() => { if (state === 'resting') { rested = -Infinity; hooks.changed(); } },() => {});
      // A client that never answers keeps the text it already has.
      wait(timeoutMs,() => { if (state === 'waiting') drop('off'); });
      return wire;
    },

    /** Claim replies. True when the sequence belonged to this protocol. */
    consume(seq) {
      if (!seq.startsWith('\x1b_RBI1;')) return false;
      // Someone started selecting. Their client wants the text behind the picture.
      if (seq === '\x1b_RBI1;T;'+id+'\x1b\\') {
        // Clearing the display would end the picture, so clear each row instead.
        if (state === 'ready') hooks.text((screen,caps) => Buffer.concat([caps.encode(screen.render(caps).replace('\x1b[2J',() =>
          Array.from({length:screen.rows},(_,y) => '\x1b['+(y+1)+';1H\x1b[K').join(''))),Buffer.from(seq,'latin1')]));
        return true;
      }
      const answer = terminal.reply(seq);
      // A door can run a picture of its own. Leave its replies alone.
      if (!answer || answer.session !== id) return false;
      if (answer.type === 'ready' && state === 'waiting') {
        hooks.clock.clearTimeout(timer);
        state = 'ready';
        encoder = new Encoder({depth:1});
        maps = [];
        places = [];
        recipes = [[],[]];
        slots = new Map();
        groups = [];
        hooks.changed(true);
      } else if (answer.type === 'reset' && (state === 'ready' || state === 'waiting')) {
        counters.resets++;
        drop(++tries >= 4 ? 'off' : 'idle');
        hooks.changed(false);
      }
      return true;
    },

    frame(screen, drawings = []) {
      if (state !== 'ready' || size !== screen.cols+'x'+screen.rows) return;
      const parts = changes(screen,drawings);
      // One character this font lacks. Text shows everything correctly.
      if (!parts) return false;
      if (!parts.length) return Buffer.alloc(0);
      counters.frames++;
      let out = '';
      for (const {edits,ops} of parts) {
        const list = quantize(ops,1,screen.cols*font.w,screen.rows*font.h);
        out += terminal.frame(encoder.frame({groups:[edits],list}),id,++sequence);
        counters.packets++;
      }
      // A long steady session has earned its retries back.
      if (sequence > 64) tries = 0;
      return count(out);
    },

    /** Forget the picture. Returns the bytes that remove it, if it was shown. */
    close(next) {
      if (next === 'resting') rested = performance.now();
      const shown = state === 'ready' || state === 'waiting';
      // Giving up and waiting out a resize both outlast a text redraw.
      if (next || shown) drop(next ?? 'idle');
      return shown ? count(terminal.end(id)) : undefined;
    },
    /** Keep text or another picture on screen until the returned function is called. */
    hold() {
      holds++;
      const end = this.close(state === 'off' ? 'off' : 'resting');
      if (end) hooks.changed(false,end);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        holds--;
        if (!holds && state === 'resting') { rested = -Infinity; hooks.changed(); }
      };
    },
    /** A new grid is a new picture, and another chance. Wait for a drag to settle. */
    resized() {
      const end = this.close('settling');
      tries = 0;
      wait(150,() => { state = 'idle'; hooks.changed(false); });
      return end;
    },
  };
}

// Changed stretches of one map row. A short unchanged gap costs less than a new edit.
function spans(old, next, from) {
  const out = [];
  for (let x = 0; x < next.length; x++) {
    if (old[from+x] === next[x]) continue;
    const last = out.at(-1);
    if (last && x-last[1] < 6) last[1] = x+1;
    else out.push([x,x+1]);
  }
  return out;
}

// Drawing coordinates are in cells. Keep every stroke inside its rectangle.
function strokes({x:left,y:top,cols,rows,ops}, w, h, paint) {
  const X = (x,r) => Math.max(left*w+r,Math.min((left+cols)*w-1-r,Math.round((left+x)*w)));
  const Y = (y,r) => Math.max(top*h+r,Math.min((top+rows)*h-1-r,Math.round((top+y)*h)));
  return ops.map(([name,...a]) => {
    if (name === 'line') {
      const [x0,y0,x1,y1,c,t = 1] = a, r = t > 1 ? Math.ceil(t/2) : 0;
      const p = [X(x0,r),Y(y0,r),X(x1,r),Y(y1,r)];
      return [['line',...p,paint(c),t,1],Math.max(Math.abs(p[2]-p[0]),Math.abs(p[3]-p[1]))*t*t];
    }
    if (name !== 'disc') throw TypeError('Unknown drawing operation '+name);
    const [x,y,r,c] = a;
    return [['disc',X(x,r),Y(y,r),r,paint(c),1],r*r*4];
  });
}
