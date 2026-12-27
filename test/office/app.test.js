import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { runApp } from '@lowtolerance/taf/runtime';
import office from '../../examples/office/app.js';
import { localFiles } from '../../examples/office/files.js';
import { Base, parseColumns, parseValue } from '../../examples/office/base.js';

const [major,minor] = process.versions.node.split('.').map(Number);
const sqlite = major > 22 || (major === 22 && minor >= 13);

function launch(t, {cols = 110, rows = 32, open = [], files = {}, local = true, destination, ids} = {}) {
  const dir = mkdtempSync(join(tmpdir(),'taf-office-test-'));
  for (const [name,text] of Object.entries(files)) writeFileSync(join(dir,name),text);
  const transport = new MemoryTransport({cells:true,cols,rows}), session = new TerminalSession(transport,{mouse:true,maxKeys:1 << 16});
  const copied = [], host = local ? {files:localFiles({cwd:dir,config:join(dir,'config','office.json')}),clipboard:text => copied.push(text),open:open.map(name => join(dir,name))} : {};
  if (ids) {
    const list = host.files.list;
    host.files.list = dir => list(dir).map(f => ({...f,id:ids[f.name]}));
  }
  const done = runApp(session,office,{...host,destination});
  done.catch(() => {});
  t.after(async () => {
    session.close();
    await done.catch(() => {});
    rmSync(dir,{recursive:true,force:true});
  });
  let frame;
  const text = () => {
    for (const next of transport.take()) frame = next;
    return Array.from({length:frame?.rows ?? 0},(_,y) => frame.ch.slice(y*frame.cols,(y+1)*frame.cols).join('')).join('\n');
  };
  // Wait for what the person would see, never for a fixed time.
  async function sees(want, hidden = false) {
    const end = Date.now()+8000;
    for (;;) {
      const now = text(), found = typeof want === 'string' ? now.includes(want) : want.test(now);
      if (found !== hidden) return now;
      if (Date.now() > end) assert.fail(`${hidden ? 'Still shows' : 'Never showed'} ${want}\n${now}`);
      await new Promise(resolve => setTimeout(resolve,5));
    }
  }
  const press = (...keys) => {
    for (const key of keys) {
      if (typeof key !== 'string') transport.send(key);
      else if (/^\^[a-z]$/.test(key)) transport.send({name:key[1],ctrl:true});
      else if (/^<\w+>$/.test(key)) transport.send({name:key.slice(1,-1)});
      else for (const ch of key) transport.send(ch === '\n' ? {name:'enter'} : {name:'char',ch});
    }
  };
  const command = async name => { press('^k'); await sees('What do you want to do?'); press(name); await sees(new RegExp(`dialog|${name}`,'i')); press('\n'); };
  const click = async (what, dx = 0) => {
    const lines = (await sees(what)).split('\n'), row = lines.findIndex(line => line.includes(what)), col = lines[row].indexOf(what)+dx;
    for (const action of ['press','release']) {
      text();
      transport.send({kind:'pointer',action,button:0,deltaRows:0,col,row,shift:false,ctrl:false,alt:false,revision:frame.pointerRevision});
      await new Promise(resolve => setTimeout(resolve,20));
    }
  };
  return {dir,transport,session,done,copied,text,sees,press,command,click,path:name => join(dir,name),read:name => readFileSync(join(dir,name),'utf8')};
}

test('write, save, change and quit a document', async t => {
  const a = launch(t);
  await a.sees('New document');
  a.press('\n');
  await a.sees('Start typing');
  a.press('# Hello\nSome **bold** text','^s');
  await a.sees('File name');
  a.press(...Array(11).fill('<backspace>'),'note\n');
  await a.sees('Saved note.md');
  assert.equal(a.read('note.md'),'# Hello\n\nSome **bold** text\n');
  a.press('!','^q');
  await a.sees('Save changes?');
  a.press('\n');
  await a.done;
  assert.equal(a.read('note.md'),'# Hello\n\nSome **bold** text!\n');
  assert.deepEqual(readdirSync(a.dir),['note.md']);
});

test('Shift and the arrows select, and copied text reaches the system clipboard', async t => {
  const a = launch(t,{files:{'a.md':'one two\n'},open:['a.md']});
  await a.sees('one two');
  a.press('<end>',...Array(3).fill({name:'left',shift:true}),'^c');
  await a.sees('Copied');
  assert.deepEqual(a.copied,['two']);
  a.press('<home>','^v');
  await a.sees('twoone two');
});

test('a changed file is not replaced without asking', async t => {
  const a = launch(t,{files:{'a.txt':'mine\n'},open:['a.txt']});
  await a.sees('mine');
  a.press('x');
  await a.sees('xmine');
  writeFileSync(a.path('a.txt'),'theirs\n');
  a.press('^s');
  await a.sees('Changed by another program');
  a.press('<escape>');
  await a.sees('Changed by another program',true);
  assert.equal(a.read('a.txt'),'theirs\n');
});

test('closing the terminal keeps unsaved work beside the original', async t => {
  const a = launch(t,{files:{'a.md':'start\n'},open:['a.md']});
  await a.sees('start');
  a.press('re');
  await a.sees('restart');
  a.session.close();
  await assert.rejects(a.done);
  assert.equal(a.read('a.md'),'start\n');
  assert.equal(a.read('a.recovered.md'),'restart\n');
});

test('saving keeps links and permissions', t => {
  const dir = mkdtempSync(join(tmpdir(),'taf-office-files-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const files = localFiles({cwd:dir,config:join(dir,'c.json')});
  writeFileSync(join(dir,'real.md'),'a');
  if (process.platform !== 'win32') {
    chmodSync(join(dir,'real.md'),0o600);
    symlinkSync(join(dir,'real.md'),join(dir,'link.md'));
    files.write(join(dir,'link.md'),'b');
    assert.equal(readFileSync(join(dir,'real.md'),'utf8'),'b');
    assert.equal(statSync(join(dir,'real.md')).mode & 0o777,0o600);
  }
  writeFileSync(join(dir,'bad.md'),Buffer.from([0xff,0xfe,0x41]));
  assert.throws(() => files.read(join(dir,'bad.md')),/UTF-8/);
  assert.throws(() => files.write(join(dir,'none','x.md'),'x'),/no folder/);
});

test('formulas point at cells, recalculate and move to a workbook on save', async t => {
  const a = launch(t,{files:{'s.csv':'item,q1,q2\nA,10,12\nB,7,5\n'},open:['s.csv']});
  await a.sees('item');
  a.press('<down>','<right>','<right>','<right>','=sum(','<left>','<left>',{name:'right',shift:true});
  await a.sees('=sum(B2:C2');
  a.press('\n');
  await a.sees(/12\s+22/);
  a.press('<up>',{name:'down',shift:true},'^d');
  await a.sees(/5\s+12/);
  a.press('^s');
  await a.sees('A CSV file cannot keep formulas');
  a.press('\n');
  await a.sees('File name');
  a.press('\n');
  await a.sees('Saved s.grid');
  assert.match(a.read('s.grid'),/"D3": "=SUM\(B3:C3\)"/);
  assert.equal(a.read('s.csv'),'item,q1,q2\nA,10,12\nB,7,5\n');
});

test('cells become a table in a document', async t => {
  const a = launch(t,{files:{'s.csv':'item,cost\nA,10\n','d.md':'Top\n'},open:['s.csv','d.md']});
  await a.sees('item');
  a.press('^a','^c');
  await a.sees('Copied');
  a.press('<f6>');
  await a.sees('Top');
  a.press('^v','^s');
  await a.sees('Saved d.md');
  assert.equal(a.read('d.md'),'Top\n\n| item | cost |\n| --- | ---: |\n| A | 10 |\n');
});

test('present a deck with the keyboard and the mouse', async t => {
  const a = launch(t);
  await a.sees('Market pitch.deck');
  await a.click('Market pitch.deck');
  await a.sees('Speaker notes');
  a.press('<f5>');
  await a.sees('Speaker notes',true);
  await a.sees('Forty stalls on the old ferry pier');
  a.press(' ');
  await a.sees('2 / 6');
  assert.doesNotMatch(a.text(),/ferry stopped/);
  a.press(' ','s');
  await a.sees('ferry stopped');
  await a.sees('Give people a moment');
  a.press('5\n');
  await a.sees('walk down to the water');
  a.press('<escape>');
  await a.sees('Slide 5 of 6');
  a.press('<escape>','d');
  await a.sees('Slide 6 of 7');
  a.press('^z');
  await a.sees('Slide 5 of 6');
});

test('records are edited, undone, filtered and queried', {skip:!sqlite}, async t => {
  const a = launch(t);
  await a.sees('Market vendors.db');
  await a.click('Market vendors.db');
  await a.sees('Sunny side');
  await a.click('vendors',1);
  // The tab also says "vendors", so wait for the table itself.
  await a.sees('4 records');
  a.press('<left>','<down>','<enter>');
  await a.sees('Tidewater Coffee');
  await a.sees('1  North rail');
  a.press('<right>','<delete>');
  await a.sees('name cannot be empty');
  a.press('<enter>','<backspace>',' Co\n');
  await a.sees('Tidewater Coffe Co');
  a.press('^z');
  await a.sees('Tidewater Coffee');
  a.press('^f','repair');
  await a.sees('2 records');
  a.press('<escape>');
  await a.sees('15 records');
  await a.click('SQL query');
  await a.sees('F5 runs the query');
  a.press('SELECT count(*) AS n, sum(fee) AS total FROM vendors','<f5>');
  await a.sees(/15\s+870/);
  await a.click('SELECT');
  a.press('^a','DELETE FROM vendors','<f5>');
  await a.sees('Run this change?');
  a.press('<right>','\n');
  await a.sees('Done. 15 records changed.');
});

test('a new database is created with typed columns and reopened', {skip:!sqlite}, async t => {
  const a = launch(t,{open:['log.db']});
  await a.sees('This database is empty');
  a.press('n');
  await a.sees('Table name');
  a.press('runs\n','day date, miles number, rain yes/no','\n');
  await a.sees('New record');
  a.press('\n');
  await a.sees('New record in runs');
  a.press('2026-12-25\n','lots\n','no\n');
  await a.sees('miles takes a number');
  a.press('<backtab>',...Array(4).fill('<backspace>'),'3.5\n','\n');
  await a.sees(/2026-12-25\s+3\.5\s+□ no/);
  a.press('^q');
  await a.done;
  assert.ok(existsSync(a.path('log.db')));
  assert.deepEqual(readdirSync(a.dir),['log.db']);
});

test('closing a database waits for its process, even during a long query', {skip:!sqlite}, async () => {
  const base = await new Base({colors:() => ({}),say() {}},{setup:'CREATE TABLE a (b)'}).start(), {temporary} = base;
  assert.ok(existsSync(temporary));
  const slow = assert.rejects(base.db.request('query',{sql:'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n) SELECT count(*) FROM n'}),/Closed/);
  await new Promise(resolve => setTimeout(resolve,100));
  await base.close();
  await slow;
  assert.equal(existsSync(temporary),false);
});

test('typed columns and values are checked', () => {
  assert.deepEqual(parseColumns('Name, due date date, ok yes/no'),[{name:'Name',type:'TEXT'},{name:'due date',type:'DATE'},{name:'ok',type:'BOOLEAN'}]);
  assert.throws(() => parseColumns('a, A'),/two columns/);
  assert.throws(() => parseColumns('a"b'),/not a column name/);
  const column = type => ({name:'x',type});
  assert.equal(parseValue('9007199254740993',column('INTEGER')),9007199254740993n);
  assert.equal(parseValue('$1,200.5',column('REAL')),1200.5);
  assert.equal(parseValue('00123',column('TEXT')),'00123');
  assert.equal(parseValue('',column('TEXT')),null);
  assert.equal(parseValue('Yes',column('BOOLEAN')),1);
});

test('the preview works without files, and every screen fits a small window', async t => {
  const a = launch(t,{local:false,cols:44,rows:12});
  await a.sees('Samples to try');
  a.press('<down>','<down>','\n');
  await a.sees('Harbor Market');
  a.press('x','^s');
  await a.sees('File name');
  a.press('\n');
  await a.sees('Kept until this preview closes');
  a.press('^o');
  await a.sees('This preview cannot reach');
  a.transport.resize(30,8);
  await a.sees('needs 44x12');
  a.transport.resize(160,50);
  await a.sees('Outline');
  a.press('^q');
  await a.done;
});

test('a long paste into the terminal arrives whole', async t => {
  const a = launch(t,{files:{'a.txt':''},open:['a.txt']});
  await a.sees('Start typing');
  a.press('word '.repeat(1500));
  await a.sees('1,500 words');
});

test('deep links resolve existing caller-bound IDs, never paths or ambiguous files',async t=>{
  const files={'draft.md':'ONLY THE DRAFT','other.md':'ANOTHER DOCUMENT'};
  const ids={'draft.md':'42','other.md':'43'};
  const a=launch(t,{files,ids,destination:'/office/document/42',open:['other.md']});
  await a.sees('ONLY THE DRAFT');
  assert.doesNotMatch(a.text(),/ANOTHER DOCUMENT/);
  for (const [destination,grants] of [
    ['/office/document/99',ids],['/office/document/../draft.md',ids],
    ['/office/document/42',{'draft.md':'42','other.md':'42'}]
  ]) {
    const b=launch(t,{files,ids:grants,destination});
    await b.sees('Document unavailable');
    assert.doesNotMatch(b.text(),/ONLY THE DRAFT|ANOTHER DOCUMENT/);
  }
  await launch(t,{local:false,destination:'/office/write'}).sees('Harbor Market');
});
