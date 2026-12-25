import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync,crc32} from 'node:zlib';
import {parseHTML,decodeEntities,textContent,walk} from '../../examples/browser/engine/html.js';
import {parseCSS,compileSelector,mediaMatches} from '../../examples/browser/engine/css.js';
import {computeStyles,length} from '../../examples/browser/engine/style.js';
import {layoutPage} from '../../examples/browser/engine/layout.js';
import {parseColor,contrast,readable} from '../../examples/browser/engine/color.js';
import {decodeImage} from '../../examples/browser/engine/image.js';
import {fitPicture} from '../../examples/browser/engine/picture.js';
import {gemtext} from '../../examples/browser/engine/smallnet.js';

const env = {width:640,height:400,dark:false};
const outline = n=>n.text !== undefined ? n.text : n.tag+(n.children.length ? '('+n.children.map(outline).join(' ')+')' : '');
const body = html=>outline(parseHTML(html).body);
function lay(html,options = {}) {
  const doc = parseHTML(html), sheets = [], media = {...env,width:(options.width ?? 80)*8};
  walk(doc.root,n=>{ if (n.tag === 'style') sheets.push(parseCSS(n.children[0]?.text ?? '',media)); });
  computeStyles(doc,sheets,media);
  const page = layoutPage(doc,{width:80,env:media,...options});
  page.text = page.rows.map(r=>r.ch.join('').trimEnd());
  page.has = s=>page.text.some(l=>l.includes(s));
  return page;
}

test('HTML: implied end tags, stray formatting and table rescue',()=>{
  assert.equal(body('<p>a<p>b<ul><li>1<li>2</ul>'),'body(p(a) p(b) ul(li(1) li(2)))');
  assert.equal(body('<b>x<div>y</b>z</div>w'),'body(b(x div(y z)) w)'.replace('y z','yz'));
  assert.equal(body('<p><b>a<p>c'),'body(p(b(a)) p(b(c)))');
  assert.equal(body('<table><tr><td>a<td>b<tr><td>c</table>'),'body(table(tbody(tr(td(a) td(b)) tr(td(c)))))');
  assert.equal(body('<table>oops<tr><td>a</table>'),'body(oops table(tbody(tr(td(a)))))');
  assert.equal(body('<a href=1>x<a href=2>y'),'body(a(x) a(y))');
  assert.equal(body('a < b <3 </ >'),'body(a < b <3 )');
  assert.equal(parseHTML('<p title="a>b" class=x>t').body.children[0].attrs.title,'a>b');
});

test('HTML: entities and hostile nesting',()=>{
  assert.equal(decodeEntities('&lt;&#39;&#x41;&nbsp;&copy &#150;&#0;&bogus;'),"<'A\u00a0© –\ufffd&bogus;");
  assert.equal(decodeEntities('?a=1&copy=2&lt=3',true),'?a=1&copy=2&lt=3');
  const deep = parseHTML('<div>'.repeat(50000)+'x');
  assert.ok(textContent(deep.body).includes('x') || deep.truncated);
  assert.ok(lay('<div>'.repeat(5000)+'deep').has('deep'));
  assert.ok(lay('<b><i><a href=x>'.repeat(2000)+'deep').has('deep'));
});

test('CSS: selectors, specificity, media, variables and layers',()=>{
  assert.equal(compileSelector('#a .b > c[d]:first-child').spec,1003001);
  assert.equal(compileSelector('a:unknown-thing'),undefined);
  assert.ok(mediaMatches('screen and (min-width: 600px)',env));
  assert.ok(!mediaMatches('print, (width < 30em)',env));
  assert.ok(mediaMatches('(400px <= width <= 700px)',env));
  const color = css=>{ const doc = parseHTML('<style>'+css+'</style><div class="a b" id=i><p>t'); const sheet = parseCSS(doc.head.children[0].children[0].text,env); computeStyles(doc,[sheet],env); return doc.body.children[0].children[0].style.color.slice(0,3).join(); };
  assert.equal(color('p{color:red} .a p{color:lime} p{color:blue}'),'0,255,0');
  assert.equal(color(':root{--c:#010203} .b{color:var(--none,var(--c))}'),'1,2,3');
  assert.equal(color('p{--x:var(--y);--y:var(--x);color:red;color:var(--x)}'),'255,0,0');
  assert.equal(color('p{color:lime} @layer z{#i p{color:red}}'),'0,255,0');
  assert.equal(color('@media print{p{color:red}} .a{& p{color:lime}}'),'0,255,0');
  assert.equal(color('p{color:lime!important} #i p{color:red}'),'0,255,0');
  assert.equal(color('p:not(.a, .b):nth-child(2n+1){color:lime}'),'0,255,0');
  assert.equal(color('p{color:red;} }}} garbage {{{ p{color:lime}'),'255,0,0');
});

test('CSS: lengths and colors',()=>{
  const at = v=>{ const l = length(v,16,env); return l && [l.px,l.pct]; };
  assert.deepEqual(at('calc(100% - 2 * 10px)'),[-20,100]);
  assert.deepEqual(at('min(50%, 100px)'),[100,0]);
  assert.deepEqual(at('clamp(1rem, 50vw, 200px)'),[200,0]);
  assert.equal(at('banana'),undefined);
  assert.deepEqual(parseColor('hsl(120 100% 50% / 50%)'),[0,255,0,.5]);
  assert.deepEqual(parseColor('#f008').map(n=>+n.toFixed(2)),[255,0,0,.53]);
  assert.equal(parseColor('url(x)'),undefined);
  assert.ok(contrast(readable([250,250,250,1],[255,255,255,1]),[255,255,255,1]) >= 2.6);
});

test('layout: wrapping, lists, floats, tables, flex and grid',()=>{
  const wrap = lay('<body style="margin:0"><p>'+'word '.repeat(40),{width:30});
  assert.ok(wrap.text.every(l=>l.length <= 30));
  assert.ok(lay('<ol start=3><li>c<li>d</ol>').has('3. c'));
  const float = lay('<body style="margin:0"><div style="float:right;width:160px">SIDE</div>'+'text '.repeat(60));
  const line = float.text.find(l=>l.includes('SIDE'));
  assert.match(line,/^text .* SIDE$/);
  assert.ok(lay('<table border=1><tr><th>A<th>B<tr><td>1<td>2</table>').has('│'));
  assert.ok(lay('<table><tr><td rowspan=2>L<td>one<tr><td>two</table>').has('L'));
  assert.match(lay('<div style="display:flex;justify-content:space-between"><b>L</b><b>R</b></div>').text.join(''),/L {40,}R/);
  assert.match(lay('<div style="display:grid;grid-template-columns:1fr 1fr 1fr"><i>a</i><i>b</i><i>c</i></div>').text.join('|'),/a +b +c/);
  assert.ok(lay('<pre>a\tb\n  c</pre>').has('  c'));
  assert.ok(!lay('<div hidden>no</div><style>.x{display:none}</style><p class=x>nor this</p>yes').has('no'));
});

test('layout: links, fields and anchors report where they are',()=>{
  const page = lay('<body style="margin:0">go <a href="/x">there now</a><p id=spot>here<p><input name=a size=10><input type=hidden name=b>');
  assert.deepEqual(page.targets.map(t=>[t.kind,t.rects[0].x,t.rects[0].w]),[['link',3,9],['field',0,10]]);
  assert.equal(page.text[page.anchors.get('spot')],'here');
  assert.equal(page.rows[0].link[4],page.targets[0].id);
  assert.equal(lay('<a href="javascript:alert(1)">x</a>').targets.length,0);
});

test('layout: nothing a page writes can reach the terminal as a control',()=>{
  const page = lay('<title>x</title><p>a\x1b[2Jb\x07c\u202ed\u009b31m&#27;]0;pwn&#7;<a href=x>\u200b\u2066z</a><pre>\x1b[31m</pre><input value="\x1b[5m">');
  for (const row of page.rows) for (const ch of row.ch) assert.doesNotMatch(ch,/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/);
  assert.ok(page.has('a[2Jbcd31m'));
});

test('hostile pages finish quickly and stay bounded',()=>{
  const began = performance.now();
  const table = lay('<table>'+('<tr>'+'<td colspan=1000 rowspan=60000>x'.repeat(30)).repeat(20)+'</table>');
  assert.ok(table.width <= 600);
  assert.ok(lay('<br>'.repeat(50000)).truncated);
  assert.ok(lay('<div style="width:1e9px;margin:1e9em;padding:99999999px">x</div>').height < 50);
  assert.ok(lay('<div style="display:grid;grid-template-columns:repeat(99999,1fr)"><p>x').height < 50);
  lay('<table><tr><td>'.repeat(3000)+'x');
  lay('<style>'+Array.from({length:3000},(_,i)=>'div div div .n'+i%7+' *~*{color:red}').join('')+'</style>'+'<div class=n1><div>'.repeat(90)+'<p>x'.repeat(3000));
  lay('<div style="display:flex"><div style="float:left">'.repeat(100)+'x'.repeat(100000));
  lay('<p style="width:calc('+'('.repeat(20000)+'1px">x');
  lay('<style>'+'@media all{'.repeat(20000)+'</style>x');
  lay('<style>'+':not('.repeat(20000)+'</style>x');
  // Several seconds of slack for a slow machine. Without limits this takes minutes.
  assert.ok(performance.now()-began < 25000,'took '+Math.round(performance.now()-began)+' ms');
});

function png(w,h,pixel) {
  const chunk = (type,data)=>{ const b = Buffer.alloc(12+data.length); b.writeUInt32BE(data.length); b.write(type,4,'latin1'); data.copy(b,8); b.writeUInt32BE(crc32(b.subarray(4,8+data.length)),8+data.length); return b; };
  const head = Buffer.alloc(13), raw = Buffer.alloc(h*(1+w*4));
  head.writeUInt32BE(w); head.writeUInt32BE(h,4); head[8] = 8; head[9] = 6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x,y),y*(1+w*4)+1+x*4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}

test('pictures: decode, scale and fit to block characters',()=>{
  const image = decodeImage(png(32,32,x=>x < 16 ? [255,0,0,255] : [0,0,0,0]));
  assert.deepEqual([image.width,image.height,[...image.data.slice(0,4)]],[32,32,[255,0,0,255]]);
  const cells = fitPicture(image,4,2,[255,255,255,1]);
  assert.equal(cells.bg[0],0x1ff0000);
  assert.equal(cells.bg[3],0x1ffffff);
  const odd = fitPicture(image,1,1,[255,255,255,1]);
  assert.ok('▌▐'.includes(odd.ch[0]));
  const gif = decodeImage(Buffer.from('R0lGODlhAgACAIAAAP8AAAAA/ywAAAAAAgACAAACA0QCBQA7','base64'));
  assert.equal(gif.width,2);
  for (const type of [Buffer.from([0x89,0x50]),Buffer.from('GIF89a'),Buffer.from([0xff,0xd8,0xff,0xda,0,8]),Buffer.from('nope')]) assert.throws(()=>decodeImage(type));
  const huge = png(1,1,()=>[0,0,0,0]);
  huge.writeUInt32BE(29000,16); huge.writeUInt32BE(29000,20);
  assert.throws(()=>decodeImage(huge),/too large/);
});

test('Gemini text becomes a page without letting markup through',()=>{
  const html = gemtext('# Hi\n=> /a A <b>link</b>\n* one\n* two\n```\n<raw>\n```\n> q').toString();
  assert.match(html,/<h1>Hi<\/h1>/);
  assert.match(html,/href="&#47;a|href="\/a"/);
  assert.doesNotMatch(html,/<b>|<raw>/);
});
