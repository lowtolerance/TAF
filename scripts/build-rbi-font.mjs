// Pack the three Spleen sizes used by RBI sessions into src/term/rbi-font-data.js.
// Usage: node scripts/build-rbi-font.mjs /path/to/spleen (https://github.com/fcambus/spleen)
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';

const from = process.argv[2];
if (!from) throw Error('Expected a Spleen checkout');
const fonts = ['8x16','6x12','5x8'].map(size => {
  const [w,h] = size.split('x').map(Number);
  const glyphs = [...readFileSync(join(from,`spleen-${size}.bdf`),'latin1')
    .matchAll(/^ENCODING (\d+)\n[^]*?^BITMAP\n([^]*?)^ENDCHAR/gm)]
    .map(m => [Number(m[1]),m[2].trim().split('\n').map(row => parseInt(row,16))])
    // Lines, blocks and dots are drawn by rule at every size.
    .filter(([code]) => code > 32 && !(code >= 0x2500 && code < 0x25a0) && !(code >= 0x2800 && code < 0x2900))
    .sort((a,b) => a[0]-b[0]);
  const bytes = Buffer.alloc(glyphs.length*(2+h));
  glyphs.forEach(([code,rows],i) => {
    if (rows.length !== h || code > 65535) throw Error('Unexpected glyph '+code);
    bytes.writeUInt16LE(code,i*(2+h));
    rows.forEach((row,y) => { bytes[i*(2+h)+2+y] = row; });
  });
  return {w,h,data:deflateSync(bytes,{level:9}).toString('base64')};
});
const license = readFileSync(join(from,'LICENSE'),'utf8').trim().split('\n').map(line => ('// '+line).trimEnd()).join('\n');
writeFileSync(new URL('../src/term/rbi-font-data.js',import.meta.url),
`// Spleen bitmap fonts, packed by scripts/build-rbi-font.mjs. Each glyph is a 16-bit
// code point and one byte per row, high bit on the left. The fonts are BSD-2-Clause.
//
${license}
export const fonts = ${JSON.stringify(fonts,null,2).replace(/"(\w+)":/g,'$1:').replaceAll('"',"'")};
`);
console.log(fonts.map(f => `${f.w}x${f.h} ${f.data.length} characters`).join('\n'));
