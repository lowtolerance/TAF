import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { BOLD, CODE, ITALIC, block, linkOf, parse, serialize, textOf } from '../../examples/office/markdown.js';
import { Rich } from '../../examples/office/rich.js';
import { breakLines, flow, hitTest, vertical } from '../../examples/office/flow.js';
import { themeFor } from '../../examples/office/theme.js';
import { drawChart, parseChart, chartSource, ticks } from '../../examples/office/charts.js';
import { shift, signatures } from '../../examples/office/formula.js';
import { Workbook, chartFrom, fromCsv, keyOf, literal, loadBook, saveBook, show, toCsv } from '../../examples/office/workbook.js';
import { layoutOf, layoutSlide, loadDeck, renderSlide, saveDeck, steps } from '../../examples/office/slides.js';
import { samples } from '../../examples/office/samples.js';
import { Screen } from '@lowtolerance/taf/term/screen';

const docs = new URL('../../docs/',import.meta.url);

test('opening and saving Markdown changes nothing', () => {
  const files = ['../README.md','../CHANGELOG.md',...readdirSync(docs).filter(n => n.endsWith('.md'))].map(name => readFileSync(new URL(name,docs),'utf8').replaceAll('\r\n','\n'));
  const odd = ['','one','a\n\n\n\nb\n','---\ntitle: x\n---\n\ntext\n','* a\n    * b\n\n  para\n','> a\n>\n> b\n','a  \nb\\\nc\n','Title\n===\ntext\n','1. a\n1. b\n','```\nopen','| a |\n|---|\n','a\r\nb\r\n','- [ ]\n- [x] y\n'];
  for (const text of [...files,...odd]) assert.equal(serialize(parse(text)),text);
});

test('edited blocks survive a save with their text and style', () => {
  let seed = 7;
  const random = n => { seed = (seed*1103515245+12345) & 0x7fffffff; return (seed >> 8)%n; };
  const letters = 'ab *_`~[]()#->1.\\ !<|+=';
  for (let round = 0; round < 4000; round++) {
    const b = block(['p','ul','quote','h','todo','ol'][random(6)],'',{level:2,indent:0});
    let mark = 0;
    for (let i = 0; i <= random(12); i++) { b.chars.push(letters[random(letters.length)]); if (!random(3)) mark = random(9); b.marks.push(mark); }
    if (!textOf(b).trim()) continue;
    const text = serialize({blocks:[b],links:['']}), again = parse(text).blocks;
    assert.equal(again.length,1,text);
    assert.equal(again[0].type,b.type,text);
    assert.equal(textOf(again[0]).trim(),textOf(b).trim(),text);
  }
  const doc = parse('Mix **bold *both* end** `code` [site](https://a.b/c "t") ~~old~~\n'), {marks,chars} = doc.blocks[0];
  assert.equal(marks[4],BOLD);
  assert.equal(marks[9],BOLD|ITALIC);
  assert.equal(marks[chars.indexOf('c')],CODE);
  assert.equal(doc.links[linkOf(marks[chars.indexOf('s')])],'https://a.b/c "t"');
  assert.equal(serialize({...doc,blocks:doc.blocks.map(b => ({...b,src:undefined}))}),'Mix **bold *both* end** `code` [site](https://a.b/c "t") ~~old~~\n');
});

const typed = (text, doc = parse('')) => {
  const rich = new Rich(doc);
  for (const ch of text) ch === '\n' ? rich.enter() : rich.type(ch);
  return rich;
};
const saved = rich => serialize({...rich.doc,blocks:rich.blocks});

test('typed Markdown becomes formatting and undo steps back through it', () => {
  const rich = typed('# Plan\nA **big** `x` day\n- one\ntwo\n\n1. first\nsecond\n\n[] task\n\n```js\nlet a\n\nend');
  assert.equal(saved(rich),'# Plan\n\nA **big** `x` day\n\n- one\n- two\n\n1. first\n2. second\n\n- [ ] task\n\n```js\nlet a\n```\n\nend\n');
  while (rich.undo()) ;
  assert.equal(rich.blocks.map(textOf).join(),'');
  while (rich.redo()) ;
  assert.match(saved(rich),/2\. second/);
  assert.equal(saved(typed('2 * 3 * 4 snake_case_name')),'2 * 3 * 4 snake_case_name\n');
});

test('editing one item keeps the rest of a file and renumbers its list', () => {
  const rich = new Rich(parse('Intro  with   spaces\n\n1. a\n2. b\n   - deep\n3. c\n\n* star\n'));
  rich.move({b:1,o:1});
  rich.enter();
  rich.type('new');
  assert.equal(saved(rich),'Intro  with   spaces\n\n1. a\n2. new\n3. b\n   - deep\n4. c\n\n* star\n');
  rich.move({b:1,o:0});
  rich.move({b:3,o:1},true);
  rich.backspace();
  assert.equal(textOf(rich.blocks[1]),'');
  rich.undo();
  assert.equal(rich.blocks.length,7);
});

test('copy, paste, links and replace work across blocks', () => {
  const rich = typed('- one\ntwo');
  rich.selectAll();
  assert.equal(rich.copy(),'- one\n- two');
  const other = typed('Start end');
  other.move({b:0,o:6});
  other.paste('**x**\n\ny');
  assert.equal(saved(other),'Start\n\n**x**\n\ny\n\nend\n');
  other.move({b:0,o:2});
  assert.equal(other.link('https://t.co'),true);
  assert.match(saved(other),/^\[Start\]\(https:\/\/t\.co\)/);
  assert.equal(other.replaceAll('START','Go'),1);
  assert.match(saved(other),/^\[Go\]\(https/);
});

test('lines wrap at words and clicks land on the right character', () => {
  const lines = breakLines([...'the quick brown'],9).map(l => 'the quick brown'.slice(l.from,l.to));
  assert.deepEqual(lines,['the quick ','brown']);
  assert.deepEqual(breakLines([...'abcdefgh'],3).map(l => l.to),[3,6,8]);
  assert.deepEqual(breakLines([...'漢字漢'],4).map(l => l.w),[4,2]);
  const {blocks} = parse('the quick brown\n\n- item\n'), laid = flow(blocks,9,{colors:themeFor('day','write'),Screen});
  assert.deepEqual(hitTest(laid,2,1).caret,{b:0,o:12});
  assert.deepEqual(hitTest(laid,99,3).caret,{b:1,o:4});
  assert.deepEqual(vertical(laid,{b:0,o:12},1,2),{b:1,o:0});
});

const book = (cells, options) => {
  const b = new Workbook(undefined,{now:() => 46381.5,random:() => 0.5,...options});
  for (const [name,v] of Object.entries(cells)) { const m = /([A-Z])(\d+)/.exec(name); b.enter(m[1].charCodeAt(0)-65,m[2]-1,v); }
  return b;
};
test('formulas give the answers other spreadsheets give', () => {
  const b = book({A1:'10',A2:'20',A3:'30',A4:'x',B1:'apple',B2:'pear',B3:'apple',C1:'$1,200.50',C2:'15%',C3:'2026-12-25',D1:'00123'});
  const cases = {
    'SUM(A1:A4)':60,'-2^2':4,'(1+2)*3':9,'2^3^2':64,'A4+1':'#VALUE!','1/0':'#DIV/0!','IFERROR(1/0,"no")':'no','IF(FALSE,1/0,3)':3,'NOPE(1)':'#NAME?',
    'SUMIF(B1:B3,"apple",A1:A3)':40,'COUNTIF(A1:A3,">10")':2,'COUNTIF(B1:B3,"p*")':1,'SUMPRODUCT((B1:B3="apple")*A1:A3)':40,'SUM(A:A)':60,'AVERAGE(A1:A3)':20,'MEDIAN(A1:A3)':20,
    'VLOOKUP("pear",B1:C3,2,FALSE)':0.15,'XLOOKUP("pear",B1:B3,A1:A3)':20,'INDEX(A1:A3,MATCH("pear",B1:B3,0))':20,'VLOOKUP("zoo",B1:C3,2,FALSE)':'#N/A',
    'ROUND(1.005,2)':1.01,'ROUND(-2.5,0)':-3,'MOD(-1,3)':2,'SUM(0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1)':1,'CEILING(4.2,0.5)':4.5,
    'TEXT(1234.5,"#,##0.00")':'1,234.50','TEXT(C3,"mmm d, yyyy")':'Dec 25, 2026','YEAR(C3)':2026,'C3-DATE(2026,12,1)':24,'EDATE(DATE(2026,1,31),1)-DATE(2026,2,28)':0,'TODAY()':46381,
    'A1&"-"&B1':'10-apple','"a""b"':'a"b','LEFT("hello",2)':'he','SUBSTITUTE("aaa","a","b",2)':'aba','TRUE':true,'1="1"':false,'"A"="a"':true,'SUM(Gone!A1)':'#REF!','SPARK(A1:A3)':'▁▅█','BAR(1,2,4)':'██░░',
  };
  for (const [source,want] of Object.entries(cases)) {
    b.enter(25,0,'='+source);
    const value = b.value(25,0), got = value?.code ?? value;
    typeof want === 'number' ? assert.ok(Math.abs(got-want) < 1e-9,`${source} gave ${got}`) : assert.equal(got,want,source);
  }
  b.enter(25,0,'=PMT(0.05/12,360,200000)');
  assert.ok(Math.abs(b.value(25,0)+1073.6432460242797) < 1e-6);
  assert.equal(b.value(3,0),'00123');
  assert.equal(b.text(2,0),'$1,200.50');
  assert.equal(Object.keys(signatures).length,113);
});

test('loops are reported and long chains recalculate', () => {
  const b = book({A1:'=B1',B1:'=A1+1',C1:'=A1',D1:'=D1'});
  for (const c of [0,1,2,3]) assert.equal(b.value(c,0).code,'#CYCLE!');
  b.enter(1,0,'5');
  assert.equal(b.value(2,0),5);
  const chain = new Workbook();
  for (let r = 0; r < 20000; r++) chain.sheet.cells.set(keyOf(0,r),{v:r ? `=A${r}+1` : '1'});
  assert.equal(chain.value(0,19999),20000);
});

test('references follow copies, inserted rows, deleted rows and renamed sheets', () => {
  assert.equal(shift('SUM(A1:$B$2)+C3',1,2),'SUM(B3:$B$2)+D5');
  assert.equal(shift('A1',-1,0),'#REF!');
  assert.equal(shift('"A1"&LOG10(A1)',0,1),'"A1"&LOG10(A2)');
  const b = book({A1:'1',A2:'2',A3:'3',C1:'=SUM(A1:A3)+$A$2'});
  b.restructure('row',1,2);
  assert.equal(b.raw(2,0),'=SUM(A1:A5)+$A$4');
  assert.equal(b.value(2,0),8);
  b.restructure('row',3,-1);
  assert.equal(b.raw(2,0),'=SUM(A1:A4)+#REF!');
  b.undo();
  b.undo();
  assert.equal(b.raw(2,0),'=SUM(A1:A3)+$A$2');
  b.addSheet();
  b.enter(0,0,"='Sheet 1'!A3*2");
  b.active = 0;
  assert.equal(b.renameSheet('Data'),true);
  b.active = 1;
  assert.equal(b.raw(0,0),'=Data!A3*2');
  assert.equal(b.value(0,0),6);
});

test('CSV keeps codes, quotes, separators and line endings', () => {
  for (const text of ['id,name,note\r\n001,"Smith, J",1.50\r\n2,\'tis,"a ""q"""\r\n3,x\r\n','a;b\n1;"x;y"\n','a\tb\n1\t2\n','\ufeffa,b\n12345678901234567890,1e5\n'])
    assert.equal(toCsv(fromCsv(text)),text);
  const b = fromCsv('n\n1\n2\n');
  b.enter(0,3,'=SUM(A2:A3)');
  assert.equal(toCsv(b),'n\n1\n2\n3\n');
  b.enter(0,4,"'=1+1");
  assert.equal(b.value(0,4),'=1+1');
  assert.match(toCsv(b),/'=1\+1\n$/);
  assert.deepEqual([literal('1/2').value,literal('1,2').value,literal('2026-02-30').value],['1/2','1,2','2026-02-30']);
});

test('workbooks round trip and damaged ones are refused', () => {
  const text = samples[1].text, b = loadBook(text);
  assert.equal(saveBook(loadBook(saveBook(b))),saveBook(b));
  assert.equal(b.text(1,14),'$4,235');
  for (const damage of [d => { d.grid = 2; }, d => { d.sheets[0].cells['A0'] = 'x'; }, d => { d.sheets[0].cells.A1 = {v:3}; }, d => { d.sheets[0].cells.A1 = 'a\x1b'; }, d => { d.sheets[1].name = 'season'; }, d => { d.sheets[0].charts[0].type = 'pie'; }]) {
    const data = JSON.parse(text);
    damage(data);
    assert.throws(() => loadBook(JSON.stringify(data)),/Not a Grid workbook/);
  }
  const chart = chartFrom(b,b.sheet.charts[0]);
  assert.deepEqual(chart.labels,['May','June','July','August','September']);
  assert.equal(chart.series.length,1);
});

test('sorting keeps blanks last and moves formulas with their rows', () => {
  const b = book({A1:'b',A2:'a10',A4:'a9',B1:'=A1&"!"',B2:'=A2&"!"',B4:'=A4&"!"'});
  b.sort({c0:0,c1:1,r0:0,r1:3},0,false);
  assert.deepEqual([0,1,2,3].map(r => b.raw(0,r)),['a9','a10','b','']);
  assert.equal(b.value(1,0),'a9!');
  assert.equal(show(-0.001,{n:'currency'}),'$0.00');
  assert.equal(show(1234567.891,{n:'comma',d:1}),'1,234,567.9');
});

test('charts parse, draw at every size and reject nonsense', () => {
  const spec = parseChart('type: line\ntitle: T\n,A,B\nx,1,-5\n"y, z",3,2');
  assert.deepEqual(spec.labels,['x','y, z']);
  assert.deepEqual(parseChart(chartSource(spec)),spec);
  assert.equal(parseChart('hello'),undefined);
  assert.equal(parseChart('type: pie\na,1'),undefined);
  assert.deepEqual(ticks(0,31,4),[0,10,20,30,40]);
  const colors = themeFor('night','write');
  for (const type of ['column','bar','line']) for (const [w,h] of [[1,1],[16,5],[24,8],[60,14]])
    for (const rows of ['a,1','a,1,2\nb,-3,4\nc,,5','a,0\nb,0',Array.from({length:90},(_,i) => `n${i},${i*1000}`).join('\n')])
      drawChart(parseChart(`type: ${type}\n${rows}`),w,h,colors);
});

test('decks round trip, keep notes and never split on their own content', () => {
  const deck = loadDeck(samples[2].text);
  assert.equal(deck.slides.length,6);
  assert.equal(saveDeck(deck),samples[2].text);
  assert.deepEqual(deck.slides.map(layoutOf),['title','content','content','content','center','title']);
  assert.equal(steps(deck.slides[1]),3);
  deck.slides[0].body = {blocks:[block('p','???'),block('hr'),block('p','---'),block('code','---\n???')],links:['']};
  deck.slides[0].notes = parse('one\n---\ntwo',{plain:true});
  const again = loadDeck(saveDeck(deck));
  assert.equal(again.slides.length,6);
  assert.deepEqual(again.slides[0].body.blocks.map(textOf),['???','','---','---\n???']);
  assert.throws(() => loadDeck('---\ndeck: 9\n---\n'),/newer version/);
});

test('slides fit any screen', () => {
  const deck = loadDeck(samples[2].text);
  for (const [w,h] of [[20,6],[44,12],[80,24],[160,50]]) deck.slides.forEach((slide,i) => {
    const screen = renderSlide(deck,i,w,h);
    assert.equal(screen.cols,w);
    for (const line of layoutSlide(deck,slide,w,h)) assert.ok(line.x >= 0,`slide ${i+1} at ${w}x${h}`);
  });
  assert.doesNotMatch(renderSlide(deck,1,80,24,1).ch.join(''),/6,000/);
  assert.match(renderSlide(deck,1,80,24,3).ch.join(''),/6,000/);
});
