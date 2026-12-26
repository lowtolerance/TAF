import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { createElement as h, createView, Timeline } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createTimeline } from '@lowtolerance/taf/ui/timeline';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { runApp } from '@lowtolerance/taf/runtime';
import studio from '../../examples/studio/app.js';
import { projectFiles } from '../../examples/studio/files.js';
import { sampleProject } from '../../examples/studio/sample.js';
import {
  blankFrame, boxPoints, componentName, createProject, entries, exportJsx, fillPoints, frameAt,
  insertFrame, limits, linePoints, loadProject, moveFrame, paint, playheadTrack, removeFrame,
  saveProject, setHold, timelineBlocks, tracksFor,
} from '../../examples/studio/model.js';

const ink = {ch:'#',fg:10,bg:1};
const dots = project => project.frames[0].ch.map((c,i) => c === '#' ? `${i%project.cols},${Math.floor(i/project.cols)}` : '').filter(Boolean);

function three() {
  let project = createProject({name:'three',cols:4,rows:2});
  for (const [i,ms] of [100,50,250].entries()) {
    const frame = {...blankFrame(4,2,ms),ch:Array(8).fill('abc'[i])};
    project = i ? insertFrame(project,i,frame) : {...project,frames:[frame]};
  }
  return project;
}

test('drawing tools cover the expected cells and leave other frames alone', () => {
  const start = createProject({cols:6,rows:4});
  assert.equal(paint(start,0,[{x:-1,y:0,...ink},{x:6,y:3,...ink}]),start);
  const line = paint(start,0,linePoints(0,0,5,3).map(p => ({...p,...ink})));
  assert.deepEqual(dots(line),['0,0','1,1','2,1','3,2','4,2','5,3']);
  assert.deepEqual(linePoints(5,3,0,0).length,6);
  assert.deepEqual(linePoints(2,2,2,2),[{x:2,y:2}]);
  assert.equal(start.frames[0].ch.join('').trim(),'');

  const box = paint(start,0,boxPoints(4,3,1,0).map(p => ({...p,...ink})));
  assert.equal(dots(box).length,12);
  assert.deepEqual(fillPoints(box,box.frames[0],2,1).map(({x,y}) => `${x},${y}`).sort(),['2,1','2,2','3,1','3,2']);
  // The border keeps the outside region separate.
  assert.equal(fillPoints(box,box.frames[0],0,0).length,4);

  const two = insertFrame(start,1,blankFrame(6,4));
  assert.equal(paint(two,1,[{x:0,y:0,...ink}]).frames[0],two.frames[0]);
});

test('frame edits respect their limits', () => {
  const project = three();
  assert.equal(removeFrame(createProject(),0).frames.length,1);
  assert.deepEqual(moveFrame(project,0,2).frames.map(f => f.ch[0]),['b','c','a']);
  assert.equal(moveFrame(project,0,-1),project);
  assert.equal(setHold(project,1,10),project);
  assert.equal(setHold(project,1,99999).frames[1].ms,limits.maxMs);
  let full = createProject({cols:1,rows:1});
  for (let i = 0; i < 80; i++) full = insertFrame(full,0,blankFrame(1,1));
  assert.equal(full.frames.length,limits.frames);
  createTimeline({id:'full',tracks:tracksFor(full,'art')});
});

test('the timeline shows each frame for exactly its hold', () => {
  const project = three();
  for (const loop of [true,false]) {
    const player = createTimeline({id:'x',loop,tracks:tracksFor(project,'art')},{now:() => 0});
    for (const [at,index] of [[0,0],[99,0],[100,1],[149,1],[150,2],[399,2]]) {
      assert.equal(player.sample(at)[0].value,index,`${at} ms`);
      assert.equal(frameAt(project,at),index);
    }
    assert.equal(player.sample(400)[0].value,loop ? 0 : 2);
  }
});

test('the frame strip fills its width and the playhead stays in the current block', () => {
  const project = three();
  for (const width of [3,4,78]) {
    const blocks = timelineBlocks(project,width);
    assert.equal(blocks[0].x,0);
    assert.equal(blocks.at(-1).x+blocks.at(-1).w,width);
    assert.ok(blocks.every(({w}) => w > 0));
    const player = createTimeline({id:'p',tracks:[playheadTrack(project,'head',blocks)]},{now:() => 0});
    for (const at of [0,60,99,100,130,150,300,399]) {
      const {value} = player.sample(at)[0], {x,w} = blocks[frameAt(project,at)];
      assert.ok(value >= x && value < x+w,`${at} ms at ${value}`);
    }
  }
});

test('projects survive a save and reject damaged files', () => {
  const project = {...sampleProject(),entry:'wipe',loop:false};
  assert.deepEqual(loadProject(saveProject(project)),project);
  const raw = () => JSON.parse(saveProject(three()));
  for (const damage of [
    p => { p.studio = 2; }, p => { p.name = '../x'; }, p => { p.cols = 5; }, p => { p.rows = 0; },
    p => { p.entry = 'spin'; }, p => { p.frames = []; }, p => { p.frames[0].ms = 1; },
    p => { p.frames[1].text[0] = 'a\x1bbb'; }, p => { p.frames[1].text[0] = 'ab漢'+'c'; },
    p => { p.frames[2].fg[0] = '77z7'; }, p => { delete p.frames[2].bg; },
  ]) {
    const value = raw();
    damage(value);
    assert.throws(() => loadProject(JSON.stringify(value)),undefined,String(damage));
  }
});

test('exported JSX compiles and plays the same cells as the preview', async t => {
  const project = {...three(),name:'3 quotes',entry:'wipe'};
  project.frames[0] = {...project.frames[0],ch:[...'"\\`${}</']};
  const source = exportJsx(project);
  assert.equal(componentName('floor three-b'),'FloorThreeB');
  assert.match(source,/export function Art3Quotes/);
  const {outputText,diagnostics} = ts.transpileModule(source,{reportDiagnostics:true,fileName:'art.jsx',
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,
      jsxImportSource:'@lowtolerance/taf'}});
  assert.deepEqual(diagnostics,[]);
  // Resolve TAF through the package's own exports.
  const file = new URL(`./.export-${process.pid}.mjs`,import.meta.url);
  writeFileSync(file,outputText);
  t.after(() => rmSync(file,{force:true}));
  const {Art3Quotes} = await import(file);

  let now = 0;
  const views = [createView({now:() => now}),createView({now:() => now})];
  const screens = [new Screen(8,3),new Screen(8,3)];
  const spec = {id:'preview',loop:true,tracks:tracksFor(project,'canvas')};
  const trees = [h(Art3Quotes,{x:2,y:1}), h(Timeline,{spec},
    h('surface',{id:'canvas',x:2,y:1,frame:project.frames[0],frames:project.frames}))];
  const seen = new Set();
  for (now = 0; now <= 1000; now += 25) {
    views.forEach((view,i) => { screens[i].clear(); view.draw(screens[i],trees[i]); });
    assert.deepEqual(screens[0].snapshot(),screens[1].snapshot(),`${now} ms`);
    seen.add(screens[0].ch.join(''));
  }
  assert.ok(seen.size > 3);
  views.forEach(view => view.motion.dispose());
});

test('files are replaced only when Studio owns them', t => {
  const dir = mkdtempSync(join(tmpdir(),'taf studio é-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'my intro.json');
  const files = projectFiles(path,{size:'80x25'});
  const project = loadProject(files.open);
  assert.deepEqual([project.name,project.cols,project.rows],['my intro',80,25]);
  assert.ok(!existsSync(path));
  files.save(saveProject(project));
  assert.deepEqual(loadProject(projectFiles(path).open),project);
  assert.throws(() => projectFiles(path,{size:'20x20'}),/new project/);
  files.exportJsx(exportJsx(project));
  files.exportJsx(exportJsx(project));
  const jsx = join(dir,'my intro.jsx');
  writeFileSync(jsx,'mine');
  assert.throws(() => files.exportJsx(exportJsx(project)),/not made by Studio/);
  assert.equal(readFileSync(jsx,'utf8'),'mine');
  assert.throws(() => projectFiles(join(dir,'big.json'),{size:'999x9'}),RangeError);
});

// Drive the real session and mouse protocol. Wait on the painted screen, not time.
async function open(t, {cols=80,rows=25,...services} = {}) {
  const transport = new MemoryTransport({cols,rows,cells:true});
  const session = new TerminalSession(transport,{mouse:true});
  t.after(() => session.close());
  const done = runApp(session,studio,services);
  done.catch(() => {}); // Closing the session after a test rejects an open app.
  let frame;
  const text = () => {
    frame = transport.take().at(-1) ?? frame;
    return frame ? Array.from({length:frame.rows},(_,y) =>
      frame.ch.slice(y*frame.cols,(y+1)*frame.cols).join('')).join('\n') : '';
  };
  const until = async pattern => {
    const end = performance.now()+5000;
    while (!pattern.test(text())) {
      if (performance.now() > end) assert.fail(`Never saw ${pattern}\n${text()}`);
      await new Promise(resolve => setTimeout(resolve,2));
    }
  };
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve));
    text();
  };
  const keys = async (...names) => {
    for (const name of names) {
      transport.send([...name].length === 1 ? {name:'char',ch:name} : {name});
      await settle();
    }
  };
  const mouse = async (col,row,extra) => {
    transport.send({kind:'pointer',col,row,button:0,deltaRows:0,shift:false,alt:false,ctrl:false,
      revision:frame.pointerRevision,...extra});
    await settle();
  };
  const click = async (col,row,extra) => {
    // A click targets one painted revision. Drain any pending animation
    // repaint, then send both events before yielding to the next frame.
    await settle();
    const revision = frame.pointerRevision;
    for (const action of ['press','release']) {
      transport.send({kind:'pointer',col,row,button:0,deltaRows:0,shift:false,
        alt:false,ctrl:false,...extra,revision,action});
    }
    await settle();
  };
  const cell = (col,row) => {
    const i = row*frame.cols+col;
    return [frame.ch[i],frame.fg[i],frame.bg[i]];
  };
  await until(/TAF STUDIO|Studio needs/);
  return {done,text,until,keys,click,mouse,cell,resize:async (c,r) => { transport.resize(c,r); await settle(); }};
}

const small = () => saveProject(createProject({name:'pad',cols:10,rows:4}));
// A 10x4 canvas is centered in the 60x14 viewport of an 80x25 window.
const at = (x,y) => [1+25+x,2+5+y];

test('mouse and keyboard draw, undo and save the same document', async t => {
  const writes = [];
  const app = await open(t,{open:small(),save:json => { writes.push(json); return 'pad.json'; }});
  await app.click(...at(2,1));
  assert.match(app.text(),/pad \*/);
  await app.keys('home','up','up');                       // 0,0 without drawing
  await app.keys('v','right','right','v');                // pen down across three cells
  await app.keys('2');
  await app.click(...at(9,0));
  await app.click(...at(9,3));                            // a vertical line
  await app.keys('escape','7');
  await app.click(...at(3,3));
  await app.keys('n','q','backspace','z','escape');       // shortcuts are plain text here
  await app.keys('s');
  await app.until(/Saved pad\.json/);
  const {frames} = loadProject(writes[0]);
  assert.deepEqual(JSON.parse(writes[0]).frames[0].text,['███      █','  █      █','         █','   nz    █']);
  assert.equal(frames.length,1);

  const undos = 3+3+2+1+4;
  await app.keys(...Array(undos+4).fill('z'));
  await app.until(/Nothing to undo/);
  await app.keys(...Array(undos).fill('y'),'s');
  await app.until(/Saved/);
  assert.equal(writes[1],writes[0]);
  await app.keys('q');
  assert.equal((await app.done).name,'pad');
});

test('pickers, pick and Shift-click use exact cells', async t => {
  const app = await open(t,{open:small()});
  await app.click(63+4,7);                                // ink 4
  await app.click(63+2,9);                                // paper 2
  await app.click(63+3,11);                               // light shade
  await app.click(...at(0,0));
  await app.click(...at(4,0),{shift:true});
  for (const x of [0,1,2,3]) assert.deepEqual(app.cell(...at(x,0)),['░',4,2]);
  await app.mouse(63,8,{action:'wheel',button:null,deltaRows:1});
  await app.click(63+8,4);                                // Pick
  await app.click(...at(1,0));
  await app.click(...at(5,2));
  await app.keys('left');
  assert.deepEqual(app.cell(...at(5,2)),['░',4,2]);
  await app.keys('escape');
  await app.until(/Leave without saving/);
  await app.keys('enter');
  await app.until(/TAF STUDIO/);
  await app.keys('q','tab','enter');
  await app.done;
});

test('preview plays, scrubs, and opens the paused frame for editing', async t => {
  const project = three();
  const app = await open(t,{open:saveProject(project)});
  await app.keys('p');
  await app.until(/Preview/);
  for (const letter of 'cab') await app.until(new RegExp(letter.repeat(4)));
  await app.keys(' ');
  await app.until(/Paused\./);
  // Let the last scheduled playback repaint finish before the click.
  await new Promise(resolve => setTimeout(resolve,100));
  app.text();
  const last = timelineBlocks(project,78)[2];
  await app.click(1+last.x,19);
  await app.until(/Paused on frame 3/);
  await app.until(/cccc/);
  await app.keys('right');
  await app.until(/aaaa/);
  await app.keys('left','left');
  await app.until(/bbbb/);
  await app.keys('escape');
  await app.until(/Frame 2 /);
  // A finished one-shot returns to editing when its strip is clicked.
  await app.keys('l','p');
  await app.until(/once/);
  await new Promise(resolve => setTimeout(resolve,500));
  app.text(); // Take the final frame, since TAF rejects clicks on an older one.
  await app.click(1+last.x,19);
  await app.until(/Frame 3 /);
  for (const entry of [...entries.slice(1),'none']) {
    await app.keys('e');
    await app.until(new RegExp(`entry ${entry} `));
  }
});

test('large canvases pan, small windows recover, and export works without a host', async t => {
  const app = await open(t,{open:saveProject(createProject({name:'splash',cols:80,rows:25}))});
  await app.keys('end','pagedown');
  await app.until(/80,25/);
  // The far corner is now the last visible cell. A click still maps to the drawing.
  await app.click(60,15);
  await app.until(/80,25/);
  await app.click(1,2);
  await app.until(/21,12/);
  await app.resize(40,10);
  await app.until(/Studio needs 80x24/);
  await app.resize(80,24);
  await app.until(/TAF STUDIO/);
  await app.keys('s');
  await app.until(/no place to save/);
  await app.keys('j');
  await app.until(/Drawn in TAF Studio/);
  await app.keys('pagedown','down');
  await app.keys('escape');
  await app.until(/TAF STUDIO/);
});
