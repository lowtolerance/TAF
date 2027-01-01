// Glyphs for sessions drawn by instruction. Letters come from a bitmap font.
// Lines, blocks and dots are drawn by rule, so they always join their neighbors.
import {brotliDecompressSync, inflateSync} from 'node:zlib';
import {fonts} from './rbi-font-data.js';

const unpack = ({w,h,data}) => {
  const bytes = inflateSync(Buffer.from(data,'base64')), map = new Map();
  for (let i = 0; i < bytes.length; i += h+2)
    map.set(bytes[i] | bytes[i+1] << 8,Uint8Array.from(bytes.subarray(i+2,i+2+h)));
  return map;
};

// Arms of each box-drawing character as left, up, right and down.
// 1 is a light stroke, 2 a heavy stroke and 3 a double stroke.
const arms = {
  '─':'1010','━':'2020','│':'0101','┃':'0202','┄':'1010','┅':'2020','┆':'0101','┇':'0202','┈':'1010','┉':'2020','┊':'0101','┋':'0202',
  '┌':'0011','┍':'0021','┎':'0012','┏':'0022','┐':'1001','┑':'2001','┒':'1002','┓':'2002','└':'0110','┕':'0120','┖':'0210','┗':'0220',
  '┘':'1100','┙':'2100','┚':'1200','┛':'2200','├':'0111','┝':'0121','┞':'0211','┟':'0112','┠':'0212','┡':'0221','┢':'0122','┣':'0222',
  '┤':'1101','┥':'2101','┦':'1201','┧':'1102','┨':'1202','┩':'2201','┪':'2102','┫':'2202','┬':'1011','┭':'2011','┮':'1021','┯':'2021',
  '┰':'1012','┱':'2012','┲':'1022','┳':'2022','┴':'1110','┵':'2110','┶':'1120','┷':'2120','┸':'1210','┹':'2210','┺':'1220','┻':'2220',
  '┼':'1111','┽':'2111','┾':'1121','┿':'2121','╀':'1211','╁':'1112','╂':'1212','╃':'2211','╄':'1221','╅':'2112','╆':'1122','╇':'2221',
  '╈':'2122','╉':'2212','╊':'1222','╋':'2222','╌':'1010','╍':'2020','╎':'0101','╏':'0202','═':'3030','║':'0303',
  '╒':'0031','╓':'0013','╔':'0033','╕':'3001','╖':'1003','╗':'3003','╘':'0130','╙':'0310','╚':'0330','╛':'3100','╜':'1300','╝':'3300',
  '╞':'0131','╟':'0313','╠':'0333','╡':'3101','╢':'1303','╣':'3303','╤':'3031','╥':'1013','╦':'3033','╧':'3130','╨':'1310','╩':'3330',
  '╪':'3131','╫':'1313','╬':'3333','╭':'0011','╮':'1001','╯':'1100','╰':'0110','╴':'1000','╵':'0100','╶':'0010','╷':'0001',
  '╸':'2000','╹':'0200','╺':'0020','╻':'0002','╼':'1020','╽':'0102','╾':'2010','╿':'0201',
};

// Filled shapes as a test on the unit square. They cover symbols the font lacks.
const shape = {
  '■':(x,y) => x > .1 && x < .9 && y > .28 && y < .74, '▪':(x,y) => x > .25 && x < .75 && y > .36 && y < .64,
  '□':(x,y,px) => x > .1 && x < .9 && y > .28 && y < .74 && !(x > .1+px && x < .9-px && y > .28+px/2 && y < .74-px/2),
  '●':(x,y) => Math.hypot(x-.5,(y-.5)*2) < .42, '•':(x,y) => Math.hypot(x-.5,(y-.5)*2) < .28, '∙':(x,y) => Math.hypot(x-.5,(y-.5)*2) < .18,
  '○':(x,y,px) => { const d = Math.hypot(x-.5,(y-.5)*2); return d < .45 && d > .45-px*1.1; },
  '◦':(x,y,px) => { const d = Math.hypot(x-.5,(y-.5)*2); return d < .34 && d > .34-px*1.1; },
  '◆':(x,y) => Math.abs(x-.5)+Math.abs(y-.5)*2 < .5, '◇':(x,y,px) => { const d = Math.abs(x-.5)+Math.abs(y-.5)*2; return d < .5 && d > .5-px*1.5; },
  '▲':(x,y) => y > .28 && y < .72 && Math.abs(x-.5) < (y-.24), '▼':(x,y) => y > .28 && y < .72 && Math.abs(x-.5) < (.76-y),
  '▶':(x,y) => x > .12 && Math.abs(y-.5)*2 < (.95-x)*.6, '◀':(x,y) => x < .88 && Math.abs(y-.5)*2 < (x-.05)*.6,
  '↵':(x,y,px) => (x > .75 && x <= .75+px && y > .3 && y < .6) || (Math.abs(y-.57) < px/3 && x > .2 && x < .8) || (x < .5 && x > .1 && Math.abs(y-.57)*2 < (x-.08)*.9),
  '▸':(x,y) => x > .25 && Math.abs(y-.5)*2 < (.85-x)*.8, '▾':(x,y) => y > .38 && Math.abs(x-.5) < (.7-y)*1.3,
};
Object.assign(shape,{'►':shape['▶'],'◄':shape['◀'],'▴':(x,y) => y < .62 && Math.abs(x-.5) < (y-.3)*1.3,'◂':(x,y) => x < .75 && Math.abs(y-.5)*2 < (x-.15)*.8});

// Everything else on Unicode's common planes, including Chinese, Japanese, Korean
// and emoji. Loaded once per process, the first time a picture is offered.
let wide, loading;
export const wideFontReady = () => !!wide;
export function loadWideFont() {
  return loading ??= import('./rbi-font-wide.js').then(({count,data}) => {
    const raw = brotliDecompressSync(Buffer.from(data,'base64')), map = new Map();
    let code = 0, at = count*4;
    for (let i = 0; i < count; i++) {
      code += raw.readUIntLE(i*3,3);
      const size = raw[count*3+i] ? 32 : 16;
      map.set(code,raw.subarray(at,at += size));
    }
    wide = map;
  });
}
/** Names the right half of a character that fills two cells. */
export const RIGHT = '\0';

// Cells are always eight pixels wide, the width of one tile. Shorter cells trim
// the empty rows around a letter, then switch to a smaller alphabet.
const sizes = [[16,0],[14,0],[12,1],[10,2],[8,2]];

/** Choose the tallest letters whose picture fits a limit, or undefined. */
export function rbiFont(cols, rows, limit = 524288) {
  const edge = limit > 524288 ? 4096 : 2048;
  const found = sizes.find(([h]) => cols*8*rows*h <= limit && cols*8 <= edge && rows*h <= edge);
  return found && load(...found);
}

const loaded = new Map();
function load(h, alphabet) {
  if (loaded.has(h)) return loaded.get(h);
  const w = 8, source = fonts[alphabet], letters = unpack(source), known = new Map();
  const large = alphabet ? load(16,0) : undefined;
  const thin = 2;
  // Center a narrower or taller letter in the cell.
  const top = (source.h-h)/2, inset = (w-source.w) >> 1;
  const fitted = rows => Uint8Array.from({length:h},(_,y) => (rows[y+top] ?? 0) >> inset);

  // Each rule returns one number per row, high bit (128) on the left.
  const draw = test => Uint8Array.from({length:h},(_,y) => {
    let bits = 0;
    for (let x = 0; x < w; x++) if (test(x,y)) bits |= 128 >> x;
    return bits;
  });
  function box(ch) {
    const [l,u,r,d] = [...arms[ch]].map(Number), mx = w >> 1, my = h >> 1;
    // A stroke covers these offsets from the center line.
    const reach = {0:[0,-1],1:[0,0],2:[-1,thin-1],3:[-1,1]};
    const on = (kind,at) => kind && at >= reach[kind][0] && at <= reach[kind][1] && (kind !== 3 || at);
    const wide = Math.max(reach[l][1],reach[r][1]), tall = Math.max(reach[u][1],reach[d][1]);
    const horizontal = (kind,other,x,y,left) => {
      if (!on(kind,y-my)) return false;
      const edge = other ? tall : 0;
      // A double stroke stops at the near side of the double stroke it meets.
      if (kind === 3 && tall === 1 && (u === 3 || d === 3)) {
        const open = y < my ? u === 3 : d === 3;
        if (open) return left ? x <= mx-1 : x >= mx+1;
      }
      return left ? x <= mx+edge : x >= mx-edge;
    };
    const vertical = (kind,other,x,y,top) => {
      if (!on(kind,x-mx)) return false;
      const edge = other ? wide : 0;
      if (kind === 3 && (l === 3 || r === 3)) {
        const open = x < mx ? l === 3 : r === 3;
        if (open) return top ? y <= my-1 : y >= my+1;
      }
      return top ? y <= my+edge : y >= my-edge;
    };
    const round = '╭╮╯╰'.includes(ch);
    const dashes = '┄┅┆┇'.includes(ch) ? 3 : '┈┉┊┋'.includes(ch) ? 4 : '╌╍╎╏'.includes(ch) ? 2 : 0;
    return draw((x,y) => {
      if (round && x === mx && y === my) return false;
      if (dashes && ((l ? x : y)*dashes/(l ? w : h))%1 > .6) return false;
      return (l && horizontal(l,u||d,x,y,true)) || (r && horizontal(r,u||d,x,y,false)) ||
        (u && vertical(u,l||r,x,y,true)) || (d && vertical(d,l||r,x,y,false));
    });
  }
  function block(code) {
    const part = (a,b) => Math.round(a*b/8);
    if (code === 0x2580) return draw((x,y) => y < h/2);
    if (code <= 0x2588) return draw((x,y) => y >= h-part(code-0x2580,h));
    if (code <= 0x258f) return draw(x => x < Math.max(1,part(0x2590-code,w)));
    if (code === 0x2590) return draw(x => x >= w/2);
    if (code === 0x2591) return draw((x,y) => !(y&1) && (x+(y&2)) % 4 === 0);
    if (code === 0x2592) return draw((x,y) => !((x+y)&1));
    if (code === 0x2593) return draw((x,y) => (y&1) || (x+(y&2)) % 4 !== 0);
    if (code === 0x2594) return draw((x,y) => y < Math.max(1,part(1,h)));
    if (code === 0x2595) return draw(x => x >= w-Math.max(1,part(1,w)));
    // Quadrants as upper left, upper right, lower left and lower right.
    const bits = [4,8,1,13,9,7,11,2,6,14][code-0x2596];
    return draw((x,y) => bits >> ((x >= w/2 ? 1 : 0)+(y >= h/2 ? 2 : 0)) & 1);
  }
  function sextant(code) {
    let bits = code-0x1fb00+1;
    if (bits >= 21) bits++;
    if (bits >= 42) bits++;
    return draw((x,y) => bits >> ((x >= w/2 ? 1 : 0)+2*Math.min(2,Math.floor(y*3/h))) & 1);
  }
  function braille(code) {
    const bits = [[1,8],[2,16],[4,32],[64,128]], tall = h < 12 ? 1 : 2;
    return draw((x,y) => {
      const col = x*2 < w ? 0 : 1, row = Math.floor(y*4/h), dx = x-col*w/2;
      return (code & bits[row][col]) && dx >= 1 && dx < 3 && y-Math.ceil(row*h/4) < tall;
    });
  }
  // Two flag letters share one wide cell pair. Other clusters show their first character.
  const flag = code => code >= 0x1f1e6 && code <= 0x1f1ff ? String.fromCharCode(code-0x1f1e6+65) : undefined;
  const fit = rows => h === 16 ? Uint8Array.from(rows) : h === 14 ? Uint8Array.from(rows.slice(1,15)) : draw((x,y) => {
    let hit = 0, all = 0;
    for (let j = Math.floor(y*16/h); j < (y+1)*16/h; j++) { all++; hit += rows[j] >> (7-x) & 1; }
    return hit/all >= .5;
  });
  function far(ch, half) {
    const code = ch.codePointAt(0), bits = wide?.get(code);
    if (!bits) return;
    const rows = Array.from({length:16},(_,y) => bits.length === 32 ? bits[y*2] << 8 | bits[y*2+1] : bits[y] << 8);
    // half: 0 left, 1 right, or undefined for a character this screen keeps in one cell.
    if (half === undefined) return fit(rows.map(r => bits.length === 16 ? r >> 8 :
      Array.from({length:8},(_,x) => (r >> (14-2*x) & 3 ? 128 >> x : 0)).reduce((a,b) => a | b)));
    return fit(rows.map(r => { const c = bits.length === 32 ? r : r >> 4; return half ? c & 255 : c >> 8; }));
  }
  function find(ch) {
    if (ch.length > 1 && ch[1] === RIGHT) {
      const half = ch[0] === 'R' ? 1 : 0, text = ch.slice(2), code = text.codePointAt(0), second = text.codePointAt(2);
      if (flag(code)) return half && !flag(second) ? new Uint8Array(h) : find(flag(half ? second : code));
      const own = text.length > 1 && code < 0x80 ? find(text[0]) : undefined;
      return own ? (half ? new Uint8Array(h) : own) : far(text,half);
    }
    const code = ch.codePointAt(0);
    if (flag(code)) return find(flag(code));
    if (arms[ch]) return box(ch);
    if (code >= 0x2571 && code <= 0x2573) return draw((x,y) => (code !== 0x2572 && Math.round((h-1-y)*(w-1)/(h-1)) === x) ||
      (code !== 0x2571 && Math.round(y*(w-1)/(h-1)) === x));
    if (code >= 0x2580 && code <= 0x259f) return block(code);
    if (code >= 0x2800 && code <= 0x28ff) return braille(code-0x2800);
    if (code >= 0x1fb00 && code <= 0x1fb3b) return sextant(code);
    if (shape[ch]) return draw((x,y) => shape[ch]((x+.5)/w,(y+.5)/h,1/w));
    if (letters.has(code)) return fitted(letters.get(code));
    // A small font borrows a symbol from the large one.
    const shown = large?.near(ch);
    if (!shown) return far(ch);
    return draw((x,y) => {
      let hit = 0, all = 0;
      for (let j = Math.floor(y*16/h); j < (y+1)*16/h; j++) for (let i = Math.floor(x*8/w); i < (x+1)*8/w; i++) {
        all++;
        hit += shown[j] >> (7-i) & 1;
      }
      return hit/all >= .34;
    });
  }
  const font = {
    w,h,
    near:ch => shape[ch] || letters.has(ch.codePointAt(0)) ? font.glyph(ch) : undefined,
    /** Rows of bits for a character, or undefined when it cannot be shown. */
    glyph(ch) {
      if (!known.has(ch)) {
        if (known.size > 8192) known.clear();
        const found = find(ch);
        // A missing one may arrive with the rest of Unicode.
        if (!found) return;
        known.set(ch,found);
      }
      return known.get(ch);
    },
  };
  loaded.set(h,font);
  return font;
}

/** Bold widens each stroke unless that would close a gap. Italic leans to the right. */
export function styled(rows, at, {h}) {
  return rows.map((bits,y) => {
    if (at & 1) bits |= bits >> 1 & ~(bits << 1);
    if (at & 4) bits = y < h*.3 ? bits >> 1 : y > h*.7 ? bits << 1 : bits;
    return bits & 255;
  });
}
