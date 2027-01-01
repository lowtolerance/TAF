// Pack GNU Unifont for characters the small fonts lack. One lazy module, about 0.7 MB.
// Usage: node scripts/build-rbi-wide-font.mjs /path/to/unifont_all.hex VERSION
import {readFileSync,writeFileSync} from 'node:fs';
import {brotliCompressSync,constants} from 'node:zlib';

const [from,version] = process.argv.slice(2);
if (!from || !version) throw Error('Expected unifont_all.hex and its version');
const glyphs = readFileSync(from,'latin1').trim().split('\n').map(line => {
  const [code,bits] = line.trim().split(':');
  return [parseInt(code,16),Buffer.from(bits,'hex')];
}).filter(([c]) => c > 0xa0 && !(c >= 0xd800 && c < 0xf900) && (c < 0x10000 || (c >= 0x1d400 && c < 0x1d800) || (c >= 0x1f000 && c < 0x1fb00)) && !(c >= 0x2500 && c < 0x25a0) && !(c >= 0x2800 && c < 0x2900))
  .sort((a,b) => a[0]-b[0]);
// Code points first, then widths, then every first row, every second row and so on.
const n = glyphs.length, codes = Buffer.alloc(n*3), wide = Buffer.alloc(n);
glyphs.forEach(([c,b],i) => {
  if (b.length !== 16 && b.length !== 32) throw Error('Unexpected glyph '+c.toString(16));
  codes.writeUIntLE(c-(i ? glyphs[i-1][0] : 0),i*3,3);
  wide[i] = b.length >> 5;
});
const raw = Buffer.concat([codes,wide,...glyphs.map(([,b]) => b)]);
const data = brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:11,[constants.BROTLI_PARAM_LGWIN]:24,[constants.BROTLI_PARAM_SIZE_HINT]:raw.length}});
writeFileSync(new URL('../src/term/rbi-font-wide.js',import.meta.url),
`// GNU Unifont ${version} glyphs, packed by scripts/build-rbi-wide-font.mjs.
// Copyright 1998-2024 Roman Czyborra, Paul Hardy, Qianqian Fang, Andrew Miller,
// Johnnie Weaver, David Corbett and the other Unifont contributors.
// Offered under the SIL Open Font License 1.1 (https://openfontlicense.org) or the
// GNU GPL version 2 or later with the GNU font embedding exception. TAF uses the OFL.
// https://unifoundry.com/unifont/
export const count = ${n};
export const data = '${data.toString('base64')}';
`);
console.log(n,'glyphs',raw.length,'bytes packed to',data.length);
