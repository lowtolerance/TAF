// Original TAF panel glyphs, distributed under this repository's MIT license.
// Regenerate from the checkout with node embedded/esp32s3/font/build.mjs.
// --check compares against the committed header. Add --preview for a proof.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {PALETTE16} from '../../../src/term/caps.js';
import {decodeCP437} from '../../../src/term/cp437.js';

// Each pair of hex digits draws one six-pixel row. Keep a one-pixel margin
// on each side. Baseline is row 12, leaving space for accents and descenders.
const glyphs = new Map();
const blank = () => Array(16).fill(0);
function draw(top, alphabet) {
  for (const [ch, text] of Object.entries(alphabet)) {
    const bytes = Buffer.from(text, 'hex');
    assert.equal(bytes.toString('hex'), text, ch);
    assert.ok(bytes.length+top <= 16 && bytes.every(b=>b<64), ch);
    const rows = blank();
    bytes.forEach((b,i)=>rows[top+i] = b<<1);
    glyphs.set(ch, rows);
  }
}

draw(3, {
  A:'0c122121213f21212121', B:'3e2121213e212121213e',
  C:'1e21202020202020211e', D:'3c22212121212121223c',
  E:'3f2020203e202020203f', F:'3f2020203e2020202020',
  G:'1e21202020272121231d', H:'212121213f2121212121',
  I:'1e0c0c0c0c0c0c0c0c1e', J:'0f02020202020222221c',
  K:'21222428302824242221', L:'2020202020202020203f',
  M:'212133332d2d21212121', N:'21313129292525232321',
  O:'1e21212121212121211e', P:'3e212121213e20202020',
  Q:'1e21212121212125221d', R:'3e2121213e2424222221',
  S:'1e2120201e010101211e', T:'3f080808080808080808',
  U:'2121212121212121211e', V:'21212121211212120c0c',
  W:'212121212d2d33332121', X:'212112120c0c12122121',
  Y:'212112120c0808080808', Z:'3f01010204081020203f',

  b:'2020202e31212121213e', d:'0101011d23212121211f',
  f:'060909083e0808080808', h:'2020202e312121212121',
  i:'0c00001c04040404041f', j:'0600000e02020202020202120c',
  k:'20202022242830282422', l:'1c040404040404040403',
  t:'0008083e080808080906',

  0:'1e21212325293121211e', 1:'040c140404040404041f',
  2:'1e21210102040810203f', 3:'3e0101020e010101211e',
  4:'02060a0a12223f020202', 5:'3f2020203e010101211e',
  6:'0e1020203e212121211e', 7:'3f010102020404080808',
  8:'1e2121211e212121211e', 9:'1e212121211f0101021c',

  '!':'0c0c0c0c0c0c00000c0c', '"':'121212',
  '#':'12123f1212123f1212', '%':'11292a12040812252522',
  '&':'1c22222214292a242619', "'":'0c0c08',
  '(':'02040808080808080402', ')':'10080404040404040810',
  '*':'0000082a1c2a08', '+':'00000808083e080808',
  '/':'01010202040408081010', '<':'00010204081008040201',
  '=':'0000003f00003f', '>':'00201008040204081020',
  '?':'1e212101020404000404', '@':'1e21212d2b2b2b2e201f',
  '[':'0e08080808080808080e', '\\':'20201010080804040202',
  ']':'1c04040404040404041c', '^':'0c1221', '`':'100804',
  '{':'0304040408100804040403', '|':'080808080808080808080808',
  '}':'3008080804020408080830', '~':'00000000192526',

  Æ:'0f14142424273c242427', '£':'0e1110103e1010102837',
  '¥':'212112123f083f080808', '₧':'382424382e292e29292e',
  'ƒ':'060909083e0808080808080830', 'ª':'1c021e221e003e',
  'º':'1c2222221c003e', '½':'1030111204081721020407',
  '¼':'1030111204081525070101', '¡':'0c0c00000c0c0c0c0c0c',
  '¿':'0808000008081020211e', 'ß':'1c2222222c222121212e',
  Γ:'3f212020202020202020', Σ:'3f20100804040810203f',
  Φ:'08081e292929291e0808', Θ:'1e2121213f212121211e',
  Ω:'1e212121212121120c33', δ:'0e10100c12212121211e',
  '±':'0808083e08080800003e', '≥':'2010080408102000003f',
  '≤':'0102040804020100003f', '÷':'000c0c00003f00000c0c',
  '°':'0c12120c', '√':'030202020212120a0a06',
  'ⁿ':'2c32222222', '²':'1c0204081e',
});

draw(6, {
  a:'1e01011f21231d', c:'1e21202020211e', e:'1e21213f20211e',
  g:'1d23212121231d01011e', m:'322d2929292929', n:'2e312121212121',
  o:'1e21212121211e', p:'2e31212121312e202020', q:'1d23212121231d010101',
  r:'2e312020202020', s:'1e21201e01211e', u:'2121212121231d',
  v:'21212112120c0c', w:'21212929292d12', x:'2121120c122121',
  y:'2121212121231d01211e', z:'3f01020408103f',

  ':':'0c0c0000000c0c', ';':'0c0c0000000c0c08',
  æ:'1a05251f24251a', '«':'000912241209', '»':'002412091224',
  '⌐':'3f2020', '¬':'3f0101',
  α:'1a25242424251a', π:'3f121212121211', σ:'1f22222222221c',
  µ:'12121212161a11101010', τ:'1f080808080906',
  '∞':'0000122d2d1200', φ:'0629292929291e080808', ε:'1e21201c20211e',
  '∩':'1e212121212121', '≡':'3f00003f00003f', '≈':'19252600192526',
  '∙':'000c0c', '·':'0008', '■':'003f3f3f3f3f3f',
});
draw(2, {'$':'08081e2928281e0909291e0808'});
draw(4, {'¢':'08081e29282829291e0808'});
draw(8, {'-':'3e'});
draw(11, {',':'0c0c0810', '.':'0c0c'});
draw(14, {_:'3f'});
draw(0, {'⌡':'08080808080808080808080808082810'});
draw(0, {'⌠':'06090908080808080808080808080808'});

const accents = {
  '\u0301':[0x08,0x10], '\u0300':[0x20,0x10], '\u0302':[0x18,0x24],
  '\u0303':[0x32,0x4c], '\u0308':[0x24,0x24], '\u030a':[0x18,0x24,0x18],
  '\u0327':[0x10,0x08,0x30],
};
function accented(ch) {
  const [letter, accent] = ch.normalize('NFD');
  assert.ok(glyphs.has(letter) && accents[accent], 'Missing glyph '+ch);
  const rows = glyphs.get(letter).slice();
  if (letter==='i') rows[3]=0;
  const top = accent==='\u0327' ? 13 : letter===letter.toUpperCase() ? 0 : 3;
  rows.splice(top, accents[accent].length, ...accents[accent]);
  return rows;
}

// Clockwise from north, per arm. A double corner joins its outer rails
// together around the inner bend. A single tee stops at the nearer rail.
const arms = {
  '│':'1010', '┤':'1011', '╡':'1012', '╢':'2021', '╖':'0021', '╕':'0012',
  '╣':'2022', '║':'2020', '╗':'0022', '╝':'2002', '╜':'2001', '╛':'1002',
  '┐':'0011', '└':'1100', '┴':'1101', '┬':'0111', '├':'1110', '─':'0101',
  '┼':'1111', '╞':'1210', '╟':'2120', '╚':'2200', '╔':'0220', '╩':'2202',
  '╦':'0222', '╠':'2220', '═':'0202', '╬':'2222', '╧':'1202', '╨':'2101',
  '╤':'0212', '╥':'0121', '╙':'2100', '╘':'1200', '╒':'0210', '╓':'0120',
  '╫':'2121', '╪':'1212', '┘':'1001', '┌':'0110',
};
function line(spec) {
  const [up,right,down,left] = [...spec].map(Number);
  const rows = blank();
  const doubleX = (up || down)===2, doubleY = (left || right)===2;
  for (const x of doubleX ? [2,4] : [3]) {
    const tee = x===2 && left || x===4 && right || x===3 && left && right;
    const end = !doubleY ? 7 : tee ? 6 : 8;
    if (up) for (let y=0; y<=end; y++) rows[y] |= 128>>x;
    if (down) for (let y=15; y>=14-end; y--) rows[y] |= 128>>x;
  }
  for (const y of doubleY ? [6,8] : [7]) {
    const tee = y===6 && up || y===8 && down || y===7 && up && down;
    const end = !doubleX ? 3 : tee ? 2 : 4;
    if (left) for (let x=0; x<=end; x++) rows[y] |= 128>>x;
    if (right) for (let x=7; x>=6-end; x--) rows[y] |= 128>>x;
  }
  // Validate actual raster seams against the expected neighboring strokes.
  const edge = bit=>rows.flatMap((row,y)=>row & bit ? [y] : []);
  assert.equal(rows[0], [0,0x10,0x28][up]);
  assert.equal(rows[15], [0,0x10,0x28][down]);
  assert.deepEqual(edge(128), [[],[7],[6,8]][left]);
  assert.deepEqual(edge(1), [[],[7],[6,8]][right]);
  return rows;
}
for (const [ch,spec] of Object.entries(arms)) glyphs.set(ch, line(spec));
for (const [ch,pattern] of Object.entries({
  '░':[0x88,0x22], '▒':[0xaa,0x55], '▓':[0x77,0xdd],
  '█':[255], '▌':[240], '▐':[15],
})) glyphs.set(ch,blank().map((_,y)=>pattern[y%pattern.length]));
glyphs.set('▀',blank().fill(255,0,8));
glyphs.set('▄',blank().fill(255,8));

const table = Array.from({length:256},(_,i)=>{
  // Preserve the stream's non-printing bytes and spacing glyphs.
  if (i<=32 || i===127 || i===255) return blank();
  const ch = decodeCP437([i]);
  const rows = glyphs.get(ch) ?? accented(ch);
  assert.ok(rows.length===16 && rows.some(Boolean), ch);
  return rows;
});
// 94 graphic ASCII characters, 127 extended, and one shared blank.
assert.equal(new Set(table.map(row=>row.join(','))).size, 94 + 127 + 1);
for (const [ch,count] of Object.entries({'░':32,'▒':64,'▓':96,'█':128,'▀':64,'▄':64,'▐':64,'▌':64})) {
  const dots = glyphs.get(ch).map(row=>row.toString(2)).join('').replaceAll('0','');
  assert.equal(dots.length, count, ch);
}
assert.equal(glyphs.get('⌠').at(-1), glyphs.get('⌡')[0]);
assert.equal(PALETTE16.length, 16);
const rgb565 = PALETTE16.map(([r,g,b])=>(r>>3)<<11 | (g>>2)<<5 | (b>>3));
const hex = (n,width=2)=>'0x'+n.toString(16).padStart(width,'0');
const header = [
  '// SPDX-License-Identifier: MIT',
  '// Generated by embedded/esp32s3/font/build.mjs. 8x16 CP437, MSB on left.',
  '#ifndef TAF_FONT_H',
  '#define TAF_FONT_H',
  '#include <stdint.h>',
  '',
  'static const uint8_t taf_font[256][16] = {',
  ...table.map((rows,i)=>`    {${rows.map(row=>hex(row)).join(',')}}, // ${hex(i)}`),
  '};',
  '',
  'static const uint16_t taf_palette[16] = {',
  ...[0,8].map(offset=>'    '+rgb565.slice(offset,offset+8).map(n=>hex(n,4)).join(', ')+','),
  '};',
  '#endif',
  '',
].join('\n');
const file = new URL('../main/taf_font.h',import.meta.url);
if (process.argv.includes('--check')) {
  assert.ok(readFileSync(file,'utf8').replaceAll('\r\n','\n')===header, 'Regenerate taf_font.h');
} else writeFileSync(file,header);

if (process.argv.includes('--preview')) {
  for (let start=32; start<256; start+=16) {
    for (let y=0; y<16; y+=2) {
      let line='';
      for (const glyph of table.slice(start,start+16)) {
        for (let bit=128; bit; bit>>=1)
          line += ' ▀▄█'[(glyph[y]&bit ? 1 : 0) | (glyph[y+1]&bit ? 2 : 0)];
      }
      console.log(line);
    }
  }
}
