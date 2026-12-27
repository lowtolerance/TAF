import assert from 'node:assert/strict';
import test from 'node:test';
import { assertAccessible, assertCleanCapture, captureApp } from '@lowtolerance/taf/testing';
import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import office from '../examples/office/app.js';
import { Base } from '../examples/office/base.js';
import { Grid } from '../examples/office/grid.js';
import { summarize } from '../examples/office/inspect.js';
import { samples } from '../examples/office/samples.js';
import { themeFor } from '../examples/office/theme.js';
import { Write } from '../examples/office/write.js';

const [major,minor] = process.versions.node.split('.').map(Number);
const sqlite = major > 22 || (major === 22 && minor >= 13);
const app = () => ({
  prefs:{},colors:kind => themeFor('night',kind),
  say(message) { this.message = message; },
  copy(data) { this.copied = data; },
});

test('Grid inspects calculated values, handles errors and updates after undo without changing files', async () => {
  const host = app(), grid = new Grid(host,{name:'numbers.csv',text:'Label,10,20,=B1+C1,=1/0,,00123\n'});
  grid.inspector(80,16);
  grid.move(6,0,true);
  const before = grid.serialize();
  await grid.key({name:'f3'});
  assert.equal(grid.inspector(80,16).w,32);
  const stats = grid.summary();
  assert.deepEqual(Object.fromEntries(stats.lines),{Blank:'1',Numbers:'3',Errors:'1',Sum:'60',Average:'20',Minimum:'10',Maximum:'30'});
  assert.deepEqual(stats.trend,[10,20,30]);
  assert.equal(grid.summary(),stats);
  assert.equal(host.copied,undefined);
  assert.equal(grid.serialize(),before);
  assert.equal(grid.dirty,false);
  grid.book.enter(1,0,'5');
  assert.match(grid.status(),/Sum 50/);
  grid.undo();
  assert.equal(grid.summary().sum,60);
  grid.commands().find(c => c.label === 'Copy summary').run();
  assert.doesNotMatch(host.copied.text,/00123|Label|=B1/);
  const doc = new Write(host);
  doc.paste(host.copied);
  assert.match(doc.serialize(),/\| Sum \| 60 \|/);
  grid.move(400,99998,true);
  assert.match(grid.summary().message,/200,000/);
  grid.commands().find(c => c.label === 'Copy summary').run();
  assert.match(host.message,/200,000/);
});

test('No partial trend or approximate totals for oversized data, blobs or 64-bit IDs', () => {
  assert.equal(summarize(Array(2049).fill(1),{}).trend,undefined);
  assert.equal(summarize([1e150,1e150],{}).trend,undefined);
  const totals = Object.fromEntries(summarize([1e308,1e308],{}).lines);
  assert.equal(totals.Sum,'Overflow');
  assert.equal(Object.fromEntries(summarize([Number.MAX_SAFE_INTEGER],{}).lines).Maximum,'9007199254740991');
  const ids = Object.fromEntries(summarize([1,9007199254740993n,{blob:2}],{field:true}).lines);
  assert.equal(ids.Numbers,'2');
  assert.equal(ids.Sum,undefined);
  assert.equal(ids.Distinct,undefined);
});

test('Base profiles only filtered pages or returned results and never submits an edit', {skip:!sqlite}, async t => {
  const host = app(), base = await new Base(host,{setup:`
    CREATE TABLE items(tag TEXT, price INTEGER);
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<320)
      INSERT INTO items SELECT CASE n WHEN 1 THEN 'private' ELSE 'stock' END, n FROM ids;
    CREATE VIEW labels AS SELECT DISTINCT tag FROM items;`}).start();
  t.after(() => base.close());
  assert.equal(base.summary().scope,'Rows 1-200 of 320');
  assert.equal(Object.fromEntries(base.summary().lines).Distinct,'2');
  await base.search('stock');
  assert.equal(base.summary().scope,'Rows 1-200 of 319');
  base.paint(80,20);
  await base.go(250,1);
  assert.equal(base.summary().scope,'Rows 171-319 of 319');
  assert.equal(Object.fromEntries(base.summary().lines).Minimum,'172');
  base.begin('99999');
  const request = base.db.request;
  base.db.request = () => assert.fail('Inspector started a database request');
  base.inspector(80,16);
  await base.key({name:'f3'});
  assert.equal(base.inspector(80,16).w,32);
  base.commands().find(c => c.label === 'Copy summary').run();
  assert.doesNotMatch(host.copied.text,/private|stock|99999/);
  assert.match(host.copied.text,/Rows 171-319 of 319/);
  assert.equal(base.edit.chars.join(''),'99999');
  base.db.request = request;
  await base.key({name:'escape'});
  await base.setMode('query');
  assert.match(base.summary().message,/query/);
  base.sql.paste('SELECT price AS "=bad", tag FROM items, (SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4)');
  await base.run();
  assert.equal(base.summary().scope,'First 1000 results');
  assert.equal(base.summary().title,'Field =bad');
  await base.key({name:'right'});
  assert.equal(base.summary().title,'Field tag');
  host.pick = ({items}) => items.find(i => i.detail === 'view');
  await base.switchTable();
  assert.equal(base.table.name,'labels');
  assert.equal(base.mode,'table');
  assert.equal(base.summary().scope,'Rows 1-2 of 2');
});

const files = {prefs:() => ({}),exists:() => true,label:path => path,
  list:() => [],read:() => samples.find(s => s.kind === 'grid').text};
async function capture(profile,steps,options = {}) {
  const r = await captureApp(office,{profile,cols:80,rows:25,steps,services:{files,open:['Budget.grid']},
    inspect:true,reducedMotion:true,...options});
  assertCleanCapture(r);
  assertAccessible(r);
  return r;
}
const keys = (...names) => names.map(key => ({key}));
const select = keys('down','right','shift-right','shift-right','shift-right','shift-right','f3');

for (const profile of ['web','ansi']) test('Grid selection inspector reflows and preserves keyboard navigation on '+profile,async () => {
  const r = await capture(profile,[...select,{resize:[44,12]},{resize:[80,25]}]);
  assert.match(r.text,/Selection B2:F2/);
  assert.match(r.text,/Maximum\s+3100/);
  assert.match(r.text,/Copy summary/);
  if (profile === 'ansi') {
    const wire = decodeCP437(Buffer.from(r.wireBase64,'base64'));
    assert.match(wire,/Selection B2:F2/);
    assert.doesNotMatch(wire.replace(/\x1b\[\?/g,''),/\?/);
    assert.doesNotMatch(r.text,/[⠀-⣿▁-▃▅-▇]/u);
  }
});

test('Compact inspection can be dismissed without editing, and a wide panel supports pointer copy',async () => {
  const compact = await capture('web',select,{cols:44,rows:12});
  assert.match(compact.text,/Find a measure/);
  const r = await capture('web',[...select,{key:'escape'}],{cols:44,rows:12});
  assert.doesNotMatch(r.text,/Find a measure/);
  assert.match(r.text,/B2:F2/);
  const wide = await capture('web',select);
  const lines = wide.text.split('\n'), y = lines.findIndex(line => line.includes('Copy summary'));
  const copied = await capture('web',[...select,{tap:[lines[y].indexOf('Copy summary'),y]}]);
  assert.match(copied.text,/Copied summary/);
});

test('Grid marks a clipped amount, follows the cursor on shrink and preserves manual scrolling', () => {
  const host = app(), grid = new Grid(host,{name:'split.csv',text:'a,b,c,d,e,$2460\n'});
  grid.book.sheet.widths.clear(); // fixed 10-column cells, leaving four cells visible in F
  grid.paint(100,30);
  grid.move(5,0);
  grid.paint(100,30);
  const frame = grid.paint(59,20);
  assert.ok(grid.cols.some(col => col.c === 5 && col.full));
  assert.match(frame.ch.join(''),/\$2,460/);
  grid.move(0,0);
  assert.match(grid.paint(59,20).ch.join(''),/###/);
  grid.pointer({action:'wheel',deltaRows:5,shift:true});
  grid.paint(59,20);
  grid.paint(44,10);
  assert.equal(grid.left,5);
  grid.book.change([],{meta:{freeze:{c:8,r:20}}});
  grid.move(9,22);
  grid.paint(44,10);
  assert.ok(grid.rows.includes(22));
  assert.ok(grid.cols.some(col => col.c === 9 && col.full));
  assert.deepEqual(grid.book.sheet.freeze,{c:8,r:20});
});

test('Go to range and Inspect survive a compact split, pane switches and expansion', async () => {
  const options = {cols:161,services:{files:{...files,read:p => p.endsWith('.grid') ? files.read() : 'Report'},open:['Budget.grid','Report.md']}};
  const steps = [...keys('ctrl-g',...'B13:F13','enter','f3','f9'),{resize:[120,25]}];
  const compact = await capture('web',steps,options);
  assert.match(compact.text,/B13:F13/);
  assert.doesNotMatch(compact.text,/Copy summary/);
  const wide = await capture('web',[...steps,...keys('f6','f6'),{resize:[161,25]}],options);
  assert.match(wide.text,/Selection B13:F13/);
  assert.match(wide.text,/Sum\s+4235/);
  assert.match(wide.text,/Report/);
});

test('Base keeps a pending edit on the original record during filtering, scrolling and reload', {skip:!sqlite}, async t => {
  const host = app(), base = await new Base(host,{setup:`
    CREATE TABLE items(label TEXT);
    INSERT INTO items VALUES ('A'),('B'),('C'),('D');`}).start();
  t.after(() => base.close());
  for (const mode of ['table','form']) {
    await base.setMode(mode);
    base.paint(80,20);
    await base.startEdit(mode);
    assert.match(await base.search('D'),/Enter.*Esc/);
    base.step(1);
    await base.pointer({action:'wheel',col:36,row:4,deltaRows:1});
    const page = base.page;
    await base.key({name:'f5'});
    await base.key({name:'r',ctrl:true});
    assert.equal(base.page,page);
    assert.equal(base.filter,'');
    assert.equal(base.record().id,1n);
    assert.match(host.message,/Enter.*Esc/);
    assert.equal(await base.finish(),true);
    assert.deepEqual(base.page.rows.map(r => r.values[0]),[mode,'B','C','D']);
  }
});

test('Base refuses stale edits against another table, column, row or insert slot', {skip:!sqlite}, async t => {
  const host = app(), base = await new Base(host,{setup:`
    CREATE TABLE first(a TEXT,b TEXT);
    CREATE TABLE second(a TEXT,b TEXT);
    INSERT INTO first VALUES ('A','B'),('C','D');
    INSERT INTO second VALUES ('E','F');`}).start();
  t.after(() => base.close());
  base.paint(80,20);
  await base.startEdit('draft');
  for (const [table,row,col] of [[0,1,0],[0,0,1],[0,2,0],[1,0,0]]) {
    await base.open(table);
    await base.go(row,col);
    assert.equal(await base.finish(),false);
    assert.equal(base.edit.chars.join(''),'draft');
    assert.match(host.message,/Esc/);
  }
  assert.equal(base.past.length,0);
  await base.key({name:'escape'});
  await base.go(base.count,0);
  await base.startEdit('new');
  await base.go(0,0);
  assert.equal(await base.finish(),false);
  assert.equal(base.record().values[0],'E');
  assert.equal(base.past.length,0);
});

test('Base keeps the typed field when a required-fields prompt is canceled or insertion fails', {skip:!sqlite}, async t => {
  const host = app(), base = await new Base(host,{setup:`
    CREATE TABLE items(label TEXT NOT NULL UNIQUE, owner TEXT NOT NULL);
    INSERT INTO items VALUES ('existing','one');`}).start();
  t.after(() => base.close());
  base.paint(80,20);
  await base.go(base.count);
  await base.startEdit('draft');
  host.ask = () => undefined;
  assert.equal(await base.finish(),false);
  assert.equal(base.edit.chars.join(''),'draft');
  host.ask = ({check}) => {
    const input = {f0:'existing',f1:'two'};
    assert.equal(check(input),undefined);
    return input;
  };
  assert.equal(await base.finish(),false);
  assert.equal(base.edit.chars.join(''),'draft');
  assert.equal(base.count,1);
  host.ask = ({check,fields}) => {
    const input = {f0:fields[0].value,f1:'two'};
    assert.equal(check(input),undefined);
    return input;
  };
  assert.equal(await base.finish(),true);
  assert.equal(base.edit,undefined);
  assert.deepEqual(base.record().values,['draft','two']);
});

test('Canceling the new record dialog stops Office from closing the Base tab', {skip:!sqlite}, async () => {
  const r = await capture('web',keys('down','end','enter','down','down','down','down','right','right','y',
    'ctrl-w','escape'),{cols:90,rows:23,services:{}});
  assert.match(r.text,/Market vendors.db/);
  assert.match(r.text,/Draft kept. Enter retries. Esc cancels./);
  assert.match(r.text,/4 records/);
});
