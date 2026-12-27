// Browser automation is installed only in a temporary CI directory.
// Start the same local gallery server as the CLI, with one disposable session per page.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {previewProject} from '../src/dev/index.js';
import {examples, root, writeStarter} from '../src/dev/project.js';
import {startServer} from '../src/dev/server.js';

const load = createRequire(resolve(process.argv[2] || '.', 'package.json'));
const {chromium} = load('playwright-core');
const browser = await chromium.launch(process.env.TAF_CHROMIUM
  ? {executablePath:process.env.TAF_CHROMIUM,headless:true}
  : {channel:'chrome',headless:true});

async function debugSnapshot(page) {
  const file = page.waitForEvent('download');
  await page.locator('#debugSave').click();
  const download = await file;
  assert.match(download.suggestedFilename(),/^taf-diagnostics-\d+-\d+\.json$/);
  return JSON.parse(readFileSync(await download.path(),'utf8'));
}

async function checkDiagnostics(page,screen) {
  const freeze = page.locator('#debugFreeze');
  const stamp = page.locator('#debugGeneration');
  const start = await stamp.textContent();
  assert.match(start,/Generation 1 · Frame 1$/);
  await page.keyboard.press('Control+Shift+Comma');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'debugFreeze');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'screen');
  await page.keyboard.type('zzz');
  await page.keyboard.press('Enter');
  await screen('Verse');
  assert.equal(await stamp.textContent(),start);
  assert.match(await page.locator('#componentTree code').textContent(),/props\.roomy = true\nstate\[0\] = 1/);
  const frozen = await debugSnapshot(page);
  assert.equal(frozen.frames,1);
  assert.equal(frozen.components[0].state[0],0);
  await freeze.click();
  assert.notEqual(await stamp.textContent(),start);
  await page.locator('#debugFilter').selectOption('input route');
  assert.equal(await page.locator('#debugEvents [data-kind=frame]').count(),0);
  const activation = page.locator('#debugEvents li').filter({hasText:'activate button'});
  await activation.getByRole('button',{name:'SetList'}).click();
  assert.ok(await page.locator('#componentTree button[aria-pressed=true]:focus').isVisible());
  assert.ok(await page.locator('#componentOutline').isVisible());
  const live = await debugSnapshot(page);
  assert.equal(live.schema,1);
  assert.equal(live.components[0].state[0],1);
  assert.ok(live.frame.changedCells>0 && live.frame.budgetMs>0);
  assert.ok(live.events.some(e=>e.kind==='route' && e.name==='SetList' && e.phase==='activate'));
  assert.ok(live.events.some(e=>e.input==='text'));
  assert.doesNotMatch(JSON.stringify(live),/zzz|Intro|Verse|Next cue|"ch"|"reader"/);
  await freeze.click();
  await page.keyboard.press('Escape');
}

// Run each disposable project through the actual watcher and browser.
// Link the checkout and its locked compiler without installing a second copy.
async function checkHotPreview(template) {
  const directory = mkdtempSync(resolve(tmpdir(),'taf-hot-'));
  let preview, page;
  try {
    writeStarter(directory,'preview',template,'unused.tgz');
    const modules = resolve(directory,'node_modules');
    mkdirSync(resolve(modules,'@lowtolerance'),{recursive:true});
    symlinkSync(root,resolve(modules,'@lowtolerance/taf'),'junction');
    symlinkSync(resolve(root,'node_modules/typescript'),resolve(modules,'typescript'),'junction');
    preview = await previewProject({directory,hot:true,reader:true,debug:template==='tsx',size:'40x14'});
    page = await browser.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(30000);
    const screen = text=>page.waitForFunction(value=>document.querySelector('#screen').textContent.includes(value),text);
    const preserved = page.locator('#reloadStatus[data-state="preserved"]');
    const diagnostics = page.locator('#reloadDiagnostics');
    await page.goto(preview.url);
    if (template==='jsx') {
      const counter = resolve(directory,'src/Counter.jsx');
      const source = readFileSync(counter,'utf8');
      await screen('Increment');
      assert.ok(await page.locator('#debugPanel').isHidden());
      await page.keyboard.press('Enter');
      await screen('Count  1');
      await page.keyboard.press('Tab');
      await page.waitForFunction(()=>document.querySelector('#reading').textContent.includes('> button Quit'));
      writeFileSync(counter,source.replace('Count  ','Clicks  '));
      await screen('Clicks  1');
      await preserved.waitFor();
      assert.match(await page.locator('#reading').textContent(),/> button Quit/);
      assert.deepEqual(errors,[]);
      console.log('Hot JSX counter retained its value and Quit focus through a component edit');
      return;
    }
    const cues = resolve(directory,'src/cues.ts');
    const source = readFileSync(cues,'utf8');
    await screen('Intro');
    await checkDiagnostics(page,screen);
    writeFileSync(cues,source.replace('Verse','Bridge'));
    await screen('Bridge');
    await preserved.waitFor();
    assert.match(await page.locator('#debugGeneration').textContent(),/Generation 2 · Frame 1$/);
    assert.equal(await page.locator('#debugFreeze').getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#debugFilter').inputValue(),'');
    assert.ok(await page.locator('#componentOutline').isHidden());
    assert.equal(await page.locator('#debugEvents [data-kind=input]').count(),0);

    writeFileSync(cues,'export const cues: readonly string[] = [5]\n');
    await diagnostics.waitFor();
    assert.match(await diagnostics.textContent(),/src\/cues\.ts:1:\d+\s+TS2322/);
    assert.ok(await page.locator('#notice').isHidden());
    await page.keyboard.press('Enter');
    await screen('Chorus');
    await page.keyboard.press('Control+Shift+Period');
    await diagnostics.waitFor({state:'hidden'});
    writeFileSync(cues,source.replace('Chorus','Refrain'));
    await screen('Refrain');
    await preserved.waitFor();
    assert.equal(await diagnostics.textContent(),'');
    for (let i=0;i<20;i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await screen('Outro');
    const recent = await debugSnapshot(page);
    assert.equal(recent.events.length,64);
    assert.ok(recent.dropped>0);
    assert.deepEqual(await page.locator('#debugEvents small').allTextContents(),recent.events.map(e=>'#'+e.seq).reverse());
    await page.setViewportSize({width:375,height:780});
    await page.locator('#debugResources summary').click();
    assert.match(await page.locator('#debugResources').innerText(),/Queue \/ peak/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('#restart').click();
    await screen('Intro');
    assert.match(await page.locator('#debugGeneration').textContent(),/Generation 1 · Frame 1$/);
    assert.equal(await page.locator('#debugEvents [data-kind=input]').count(),0);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('#headline').filter({hasText:'Session ended'}).waitFor();
    assert.equal((await debugSnapshot(page)).closed,true);
    assert.equal(await page.locator('#debugEvents button:enabled').count(),0);
    console.log('Diagnostics passed keyboard review, owner geometry, JSON export, bounded routing, reload, restart and exit');
    assert.deepEqual(errors,[]);
    console.log('Hot preview preserved state through edits, compile failure, keyboard input and recovery');
  } finally {
    await page?.close();
    await preview?.close();
    rmSync(directory,{recursive:true,force:true,maxRetries:5});
  }
}

// Use only the bundled samples and the same keys a terminal caller sends.
// The live app starts at dawn independently of the simulated night capture.
async function checkStudio(page,wait) {
  async function key(name,label) {
    await page.keyboard.press(name);
    await wait(label);
  }
  await wait('TAF STUDIO');
  await page.locator('#fxOpen').click();
  await page.locator('#fxKind').selectOption('ring');
  await page.locator('#fxPlay').click();
  assert.equal(JSON.parse(await page.locator('#fxWire').textContent()).kind,'ring');
  assert.match(await page.locator('#fxInfo').textContent(),/85 bytes|Reduced motion/);
  await page.locator('#fxClose').click();
  await wait('Dawn   /');
  await page.locator('#glyphOpen').click();
  for (const height of [8,14,16]) {
    await page.locator('#glyphFile').setInputFiles({
      name:'test.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(256*height),
    });
    await page.waitForFunction(h=>document.querySelector('#pixels').children.length===8*h,height);
    await page.locator('#glyphSlot').selectOption('240');
    await page.locator('#pixels button').first().click();
    const save=page.waitForEvent('download');
    await page.locator('#glyphSave').click();
    const expected=Buffer.alloc(256*height);
    expected[240*height]=128;
    assert.deepEqual(readFileSync(await (await save).path()),expected);
    await page.locator('#glyphUndo').click();
    await page.locator('#glyphMode').selectOption('Unsupported');
    assert.ok(await page.locator('#glyphPreview').isHidden());
    await page.locator('#glyphMode').selectOption('Inline');
  }
  await page.locator('#glyphClose').click();
  await page.locator('#screen').focus();
  await key('Enter','Night   /');
  await key('c','ANSI16 / CP437');
  await wait('Night   /');
  await key('3','Panorama');
  await key('4','input enter');
  await key('5','Budget');
  await key('l','F8 Tools');
  await wait('Dawn   /');
  await key('Enter','Night   /');
  await key('F8','Q Stop');
  await key('q','Components / live');
  await wait('Panorama');
  await key('1','light-table/app.jsx');
  await key('Enter','Arrows and PgUp');
  await key('Escape','FILES');
  await key('6','Project tools');
  await key('Enter','ansi  Tab, resize and cleanup passed');
  await wait('web  Tab, resize and cleanup passed');
  console.log('TAF Studio passed keyboard simulation, CP437 profile, inspection, live input, source browsing and sample tests');
}

// Exercise the project path through the same CLI a developer uses. Neither
// the source directory nor the trust decision is an HTTP input.
async function checkStudioProject(page,wait,position,touch) {
  const child=spawn(process.execPath,[resolve(root,'src/dev/cli.js'),'studio',resolve(root,'examples/pulse-lab'),
    '--web','--trust-project','--port','0','--size','100x27'],{stdio:['ignore','pipe','inherit']});
  const closed=once(child,'close');
  try {
    const [line]=await once(createInterface({input:child.stdout}),'line',{signal:AbortSignal.timeout(15000)});
    await page.goto(line.match(/http:\/\/127\.0\.0\.1:\d+/)[0]);
    async function key(name,label) {
      if (touch && ['2','I','L','F8','P','Q','Space','Esc','.','←'].includes(name))
        await page.locator('#controls kbd').getByText(name,{exact:true}).tap();
      else await page.keyboard.press(name==='←'?'ArrowLeft':name==='Esc'?'Escape':name);
      await wait(label);
    }
    await wait('Web preview');
    await key('2','Probe 8,3');
    await key('I','APP KEYS');
    await key('←','Probe 7,3');
    await key('Space','Ping 0ms');
    await key('F8','Step 2');
    await key('.','Ping 100ms');
    await key('L','F8 Tools');
    await key('F8','Q Stop');
    await key('P','Paused');
    await key('5','LIVE / stats');
    await wait('web  62x26');
    await key('F8','F8 Tools');
    await key('←','Probe 7,3');
    await key('Space','Ping 0ms');
    await key('Esc','Menu open');
    await key('Esc','Tracking');
    await key('F8','Q Stop');
    await key('.','Ping 100ms');
    await key('F8','F8 Tools');
    await page.locator('#screen').scrollIntoViewIfNeeded();
    const [x,y]=await position('@');
    const dx=await page.evaluate(()=>8*document.querySelector('#screen').getBoundingClientRect().width/window.lastFrame.cols);
    if (touch) {
      const cdp=await page.context().newCDPSession(page);
      const drag=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      await drag('touchStart',[{x,y}]);
      await drag('touchMove',[{x:x+dx,y}]);
      await wait('Aiming 15,3');
      await drag('touchEnd',[]);
      await cdp.detach();
    } else {
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y,{steps:4});
      await wait('Aiming 15,3');
      await page.mouse.up();
    }
    await wait('Target 15,3');
    await wait('LIVE / stats');
    await key('F8','Q Stop');
    await key('P','P Pause');
    await wait('Ping 1500ms');
    await key('Q','Components / live');
    console.log('Studio trusted project passed keyboard, Escape, live stats, pause, step, drag, resume and stop');
  } finally {
    child.kill();
    await closed;
  }
}

async function checkActions() {
  const path='scripts/fixtures/actions.js';
  const server=await startServer({apps:[{name:'Actions',icon:'code',path,entry:resolve(root,path),exportName:'default'}],
    port:0,watch:false});
  const page=await browser.newPage();
  try {
    const screen=value=>page.waitForFunction(v=>document.querySelector('#screen').textContent.includes(v),value);
    await page.goto(server.url);
    await screen('- - ready 0');
    await page.keyboard.down('ArrowLeft');
    await screen('left - press left 1');
    await page.keyboard.down('ArrowLeft'); // auto-repeat
    await page.keyboard.down('Space');
    await screen('left fire press fire 2');
    await page.keyboard.up('ArrowLeft');
    await screen('- fire release left 2');
    await page.locator('#restart').focus();
    await screen('- - release left 2'); // focus loss clears held actions
    await page.keyboard.up('Space');
    await page.locator('#screen').focus();
    await page.keyboard.press('a');
    await screen('- - release left 3');
    console.log('Chrome passed simultaneous actions, repeat suppression, release and blur cleanup');
  } finally {
    await page.close();
    await server.close();
  }
}

let server, survey, deck, guide, workbench, catalog, harbor, workspace, studio;
try {
  await checkActions();
  await checkHotPreview('jsx');
  await checkHotPreview('tsx');
  server = await startServer({apps:[examples.find(app=>app.name==='Checklist')],port:0,watch:false});
  const path = 'examples/surface/app.js';
  survey = await startServer({apps:[{name:'Survey',icon:'code',path,entry:resolve(root,path),exportName:'default'}],port:0,watch:false});
  deck = await startServer({apps:[examples.find(app=>app.name==='Stepdeck')],port:0,watch:false});
  const source = 'packages/kit/example/app.jsx';
  guide = await startServer({apps:[{name:'Field guide',icon:'code',path:source,entry:resolve(root,source),exportName:'default'}],port:0,watch:false});
  const jsx = 'examples/workbench/app.jsx';
  workbench = await startServer({apps:[{name:'Workbench',icon:'code',path:jsx,entry:resolve(root,jsx),exportName:'default'}],
    port:0, watch:false, inspect:true});
  const catalogSource = 'examples/catalog/app.jsx';
  catalog = await startServer({apps:[{name:'Catalog',icon:'code',path:catalogSource,entry:resolve(root,catalogSource),exportName:'default'}],
    port:0,watch:false,inspect:true,reader:true});
  studio = await startServer({apps:[examples.find(app=>app.name==='TAF Studio')],
    port:0,watch:false,reader:true,size:'100x27'});
  const desk = 'packages/kit/example/workspace.jsx';
  workspace = await startServer({apps:[{name:'Liner Notes',icon:'code',path:desk,
    entry:resolve(root,desk),exportName:'default'}],port:0,watch:false,inspect:true,reader:true,size:'75x21'});
  const harborSource = 'examples/harbor/app.jsx';
  harbor = await startServer({apps:[{name:'Night Harbor',icon:'code',path:harborSource,
    entry:resolve(root,harborSource),exportName:'default'}],port:0,watch:false,inspect:true,reader:true});
  for (const touch of [false,true]) {
    const page = await browser.newPage({
      viewport:touch ? {width:412,height:860} : {width:1366,height:900},
      deviceScaleFactor:touch ? 2 : 1.25, hasTouch:touch, isMobile:touch,
    });
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    // Observe public frame messages to locate the visible labels. All input
    // travels through the browser, canvas hit testing and the real preview host.
    await page.addInitScript(()=>{
      // Observe the real preview mix after gain. Leave the destination
      // connection intact and inspect rendered samples in a second branch.
      window.contexts = [];
      window.peak = 0;
      window.AudioContext = class extends AudioContext {
        constructor(...args) {
          super(...args);
          window.contexts.push(this);
          const meter = this.createAnalyser();
          const samples = new Float32Array(meter.fftSize);
          const measure = () => {
            if (this.state === 'closed') return;
            meter.getFloatTimeDomainData(samples);
            window.peak = Math.max(window.peak, ...samples);
            requestAnimationFrame(measure);
          };
          requestAnimationFrame(measure);
          const gain = this.createGain.bind(this);
          this.createGain = () => {
            const node = gain();
            node.connect(meter);
            return node;
          };
        }
      };
      window.EventSource = class extends EventSource {
        constructor(...args) {
          super(...args);
          this.addEventListener('message',message=>{
            const frame = JSON.parse(message.data);
            if (frame.type==='frame') window.lastFrame = frame;
          });
        }
      };
    });
    await page.goto(server.url);
    const wait = async (label,present=true)=>{
      await page.waitForFunction(([label,present])=>
        window.lastFrame?.ch.join('').includes(label)===present,[label,present]);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    };
    async function resize(cols,rows) {
      await page.locator('#size').selectOption(cols+'x'+rows);
      await page.waitForFunction(([w,h])=>window.lastFrame.cols===w && window.lastFrame.rows===h,[cols,rows]);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    }
    async function position(label) {
      await wait(label);
      return page.evaluate(label=>{
        const {ch,cols,rows} = window.lastFrame;
        const i = ch.join('').indexOf(label);
        const rect = document.querySelector('#screen').getBoundingClientRect();
        return [rect.x+(i%cols+label.length/2)*rect.width/cols,
          rect.y+(Math.floor(i/cols)+0.5)*rect.height/rows];
      },label);
    }
    async function press(label) {
      const coords = await position(label);
      if (touch) await page.touchscreen.tap(...coords);
      else await page.mouse.click(...coords);
    }
    async function dragDivider(cells,hint) {
      const [x,y] = await position('╬');
      const dx = await page.evaluate(distance=>
        document.querySelector('#screen').getBoundingClientRect().width/window.lastFrame.cols*distance,cells);
      if (touch) {
        const cdp = await page.context().newCDPSession(page);
        const drag = (type,touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
        await drag('touchStart',[{x,y}]);
        await drag('touchMove',[{x:x+dx,y}]);
        await wait(hint);
        await drag('touchEnd',[]);
        await cdp.detach();
      } else {
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+dx,y,{steps:5});
        await wait(hint);
        await page.mouse.up();
      }
      await wait(hint,false);
      assert.ok(Math.abs((await position('╬'))[0]-x-dx)<2);
    }
    const question = 'Delete the selected task?';
    try {
      await wait('1 / 4 complete');
      if (!touch) {
        await page.mouse.move(...await position('Pick a station'));
        const sent = page.waitForResponse(r=>r.url().endsWith('/input') && r.request().postData()?.includes('"wheel"'));
        await page.mouse.wheel(0,120);
        assert.equal((await sent).status(),204);
        await press('Toggle');
        await wait('[x] Tune the receiver');
        await press('Toggle');
        await wait('1 / 4 complete');
      }
      await press('Delete');
      await wait(question);
      await press('Cancel');
      await wait(question,false);
      await wait('1 / 4 complete');
      await page.locator('#size').selectOption('80x25');
      await page.waitForFunction(()=>window.lastFrame.cols===80 && window.lastFrame.rows===25);
      await press('Delete');
      await wait(question);
      await page.keyboard.press('Escape');
      await wait(question,false);
      await press('Delete');
      await wait(question);
      await press('OK');
      await wait(' / 3 complete');
      await page.goto(survey.url);
      await wait('Pick a cell');
      await press('X');
      await wait('Selected (8,3)');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await wait('Selected (9,3)');
      await page.goto(deck.url);
      await wait('KICK 01 ON');
      const sound = page.locator('#sound');
      const tap = locator => touch ? locator.tap() : locator.click();
      await press('[ Play ]');
      await wait('PLAYING');
      assert.equal(await page.evaluate(()=>window.contexts.length),0);
      await tap(sound);
      await page.waitForFunction(()=>document.querySelector('#sound').ariaPressed==='true' && window.peak>0.001);
      await tap(sound);
      await page.waitForFunction(()=>window.contexts[0].state==='closed');
      await press('[ Stop ]');
      await wait('STOPPED');
      await press('[ Bank ]');
      await press('Four floor');
      await wait('02    Four floor');
      await tap(sound);
      await page.waitForFunction(()=>document.querySelector('#sound').ariaPressed==='true');
      await tap(page.locator('#restart'));
      await wait('Backbeat');
      await page.waitForFunction(()=>window.contexts.length===2 && window.contexts.every(ctx=>ctx.state==='closed'));
      assert.equal(await sound.getAttribute('aria-pressed'),'false');
      await page.goto(guide.url);
      await wait('FIELD GUIDE');
      await page.locator('#size').selectOption('80x25');
      await page.waitForFunction(()=>window.lastFrame.cols===80 && window.lastFrame.rows===25);
      await wait('Index 24  /  55 Page');
      await press('Components');
      await press('A first component');
      await wait('Counter.jsx');
      await dragDivider(6,'Release to resize');
      await wait('Index 30  /  49 Page');
      await page.keyboard.press('ArrowLeft');
      await wait('Index 29  /  50 Page');
      await press('[ View ]');
      await press('Reset divider');
      await wait('Index 24  /  55 Page');
      await wait('Counter.jsx');
      assert.equal(await page.locator('#inspector').isVisible(),false);
      await page.goto(workbench.url);
      await wait('SESSION TIMERS');
      await page.locator('#inspector').waitFor({state:'visible'});
      const components = page.locator('#componentTree');
      const rootRow = components.locator('li').first();
      assert.equal(await rootRow.locator('strong').textContent(),'Workbench');
      assert.match(await rootRow.locator('small').textContent(),/app.jsx:\d+:/);
      assert.match(await rootRow.locator('span').textContent(),/useReducer/);
      const timer = components.locator('li').filter({has:page.locator('strong',{hasText:/^Timer$/})}).first();
      assert.match(await timer.locator('span').textContent(),/useContext.*useEffect/);
      assert.ok(await components.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert.match(await page.locator('#inspectionSummary').textContent(),/Focus 4 of 7/);
      await press('Start');
      await wait('Pause');
      for (const [cols,rows] of [[40,14],[132,43],[160,50],[240,80],[80,25]]) {
        await resize(cols,rows);
        await wait('Pause');
        const active = await page.locator('#layoutActive').textContent();
        assert.equal(active.includes('roomy'),cols>=64);
      }
      await tap(page.locator('#layoutHighlight'));
      const outline = page.locator('#layoutOutline');
      await outline.waitFor({state:'visible'});
      assert.equal(await outline.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
      await page.locator('#screen').scrollIntoViewIfNeeded();
      await press('Reverse');
      await page.waitForFunction(()=> {
        const text = window.lastFrame.ch.join('');
        return text.indexOf('Build') < text.indexOf('Design') && text.indexOf('Design') < text.indexOf('Pause');
      });
      await press('Add Review');
      await wait('Drop Review');
      await page.waitForFunction(()=>document.querySelector('#inspectionSummary').textContent.includes('of 9'));
      await press('Drop Review');
      await wait('Add Review');
      await page.waitForFunction(()=>document.querySelector('#inspectionSummary').textContent.includes('of 7'));
      await tap(page.locator('#restart'));
      await wait('SESSION TIMERS');
      await wait('Pause',false);
      await page.goto(catalog.url);
      await wait('APPLICATION CATALOG');
      await press('Community board');
      await wait('example.reader');
      await press('[ Open ]');
      await wait('Print swap');
      await page.keyboard.press('n');
      await wait('Apple harvest');
      await page.keyboard.press('Escape');
      await wait('example.reader');
      await press('Workbench');
      await wait('example.workbench');
      await press('[ Open ]');
      await wait('SESSION TIMERS');
      await page.keyboard.press('Escape');
      await wait('example.workbench');
      await press('[ Refresh ]');
      await wait('Catalog refreshed.');
      await press('[ P Plain ]');
      await wait('APPLICATION CATALOG  Plain');
      await press('[ P Panel ]');
      await wait('APPLICATION CATALOG  Plain',false);
      await wait('example.workbench');
      await press('[ L ES ]');
      await wait('Catálogo de aplicaciones');
      await press('Tablón de anuncios');
      await page.waitForFunction(()=>document.querySelector('#announcement').textContent.includes('Tablón de anuncios'));
      const transcript = page.locator('#reading');
      assert.equal(await transcript.getAttribute('lang'),'es');
      assert.match(await transcript.textContent(),/lista 2 aplicaciones aprobadas.*Tablón de anuncios/);
      await page.locator('#screen').focus();
      for (const expanded of [false,true]) {
        if (expanded) await tap(page.locator('#expand'));
        assert.equal(await page.locator('#panel').evaluate(node=>node.classList.contains('expanded')),expanded);
        await page.keyboard.press('Shift+Escape');
        assert.ok(await transcript.evaluate(node=>{
          const rect = node.getBoundingClientRect();
          return node===document.activeElement &&
            node===document.elementFromPoint(rect.left+12,rect.top+12);
        }));
        await page.keyboard.press('Escape');
        assert.ok(await page.locator('#screen').evaluate(node=>node===document.activeElement));
      }
      await page.keyboard.press('Enter');
      await wait('Intercambio de fotos');
      await page.keyboard.press('n');
      await wait('Cosecha de manzanas');
      await page.waitForFunction(()=>document.querySelector('#announcement').textContent.includes('Cosecha de manzanas'));
      assert.match(await transcript.textContent(),/puerta roja/);
      await page.keyboard.press('Escape');
      await wait('example.reader');
      await press('[ L EN ]');
      await wait('APPLICATION CATALOG');
      assert.equal(await transcript.getAttribute('lang'),'en');
      await page.goto(studio.url);
      await checkStudio(page,wait);
      await checkStudioProject(page,wait,position,touch);
      await page.goto(workspace.url);
      await wait('LINER NOTES');
      assert.equal(await page.locator('#size').inputValue(),'75x21');
      await page.keyboard.type('Keep');
      await wait('Keep');
      await tap(sound);
      await page.waitForFunction(()=>window.peak>0.001,undefined,{timeout:16000});
      const token = await page.evaluate(()=>window.lastFrame.inspector.motion.timelines[0].token);
      await resize(40,14);
      await page.keyboard.type(' this');
      await wait('Keep this');
      await page.keyboard.press('F2');
      await wait('Esc Back to draft');
      await resize(132,43);
      await wait('Esc Back to draft');
      await page.keyboard.press('Escape');
      await wait('Esc Back to draft',false);
      await wait('Crate');
      await page.keyboard.type(' edit');
      await wait('Keep this edit');
      assert.doesNotMatch(await transcript.textContent(),/Keep this edit/);
      await resize(80,25);
      await dragDivider(7,'Release to set draft');
      assert.equal(await page.evaluate(()=>window.lastFrame.inspector.motion.timelines[0].token),token);
      await page.evaluate(()=>{window.peak=0;});
      await page.waitForFunction(()=>window.peak>0.001,undefined,{timeout:16000});
      assert.equal(await page.evaluate(()=>window.contexts.length),1);
      await tap(sound);
      console.log('Responsive inspector and Liner Notes passed presets, typing, modal, divider, motion and optional sound');
      await page.goto(harbor.url);
      await wait('NIGHT HARBOR');
      const transport = page.locator('#motionPlay');
      await tap(transport);
      await wait('P Play');
      assert.match(await page.locator('#motionCosts').textContent(),/Channel 1/);
      const slider = page.locator('#motionScrub');
      await slider.focus();
      await page.keyboard.press('Home');
      await page.waitForFunction(()=>document.querySelector('#motionTime').textContent==='0 / 12000 ms');
      await tap(page.locator('[data-action="next"]'));
      await page.waitForFunction(()=>window.lastFrame.inspector.motion.timelines[0].positionMs>0);
      await tap(page.locator('[data-action="back"]'));
      await page.waitForFunction(()=>document.querySelector('#motionTime').textContent==='0 / 12000 ms');
      await tap(sound);
      await page.waitForFunction(()=>document.querySelector('#sound').ariaPressed==='true');
      await page.locator('#screen').scrollIntoViewIfNeeded();
      await press('D Dawn');
      await wait('D Night');
      await tap(transport);
      await wait('P Pause');
      await page.waitForFunction(()=>window.peak>0.001,undefined,{timeout:22000});
      await tap(sound);
      await page.emulateMedia({reducedMotion:'reduce'});
      await tap(page.locator('#restart'));
      await wait('M reduced');
      assert.ok(await transport.isDisabled());
      assert.match(await transcript.textContent(),/Still view/);
      assert.deepEqual(errors,[]);
      console.log('Night Harbor passed frame stepping, scrubbing, audio, scene change and reduced motion');
      console.log('Chrome',browser.version(),touch?'emulated touch':'mouse and wheel','passed cancel, resize, Escape, confirm, surface coordinates, child selection, opt-in Web Audio, JSX kit drag, keyed timers, live inspection, catalog child return, language switching, reading view and live announcements');
    } catch (err) {
      console.error(errors,await page.evaluate(()=>window.lastFrame?.ch.join('').trim() ?? document.body.innerText));
      throw err;
    } finally { await page.close(); }
  }
} finally {
  await browser.close();
  await server?.close();
  await survey?.close();
  await deck?.close();
  await guide?.close();
  await workbench?.close();
  await catalog?.close();
  await harbor?.close();
  await workspace?.close();
  await studio?.close();
}

// Run each standalone export and preview check in its own process. Pass
// only the Playwright install path, never an optional demo output filename.
for (const name of ['touch','midi','stepdeck']) {
  const child=spawn(process.execPath,[resolve(root,'scripts/check-'+name+'.mjs'),process.argv[2]||'.'],
    {stdio:'inherit'});
  const [code,signal]=await once(child,'close');
  assert.equal(code,0,'Browser check '+name+' exited with '+(signal||code));
}
