// Exercise the shipped examples as standalone consumers. Each process resolves
// its public imports from its own isolated runtime, away from this checkout.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setImmediate as turn,setTimeout as delay} from 'node:timers/promises';

const apps=['ai-agent','ai-board','ai-orchestration','ai-search','ai-vision','ai-voice','ai-world'];
const profiles=['ansi16','indexed256','truecolor','graphics','plain'];
const keys={enter:'\r',f2:'\x1bOQ',f10:'\x1b[21~'};
const file=fileURLToPath(import.meta.url);
const root=dirname(dirname(file));

async function exercise(name,tier,cols,rows) {
  const {TerminalSession}=await import('@lowtolerance/taf/session');
  const {runApp}=await import('@lowtolerance/taf/runtime');
  const {runView}=await import('@lowtolerance/taf/ui');
  const {makeCaps}=await import('@lowtolerance/taf/term/caps');
  const {MemoryTransport}=await import('@lowtolerance/taf/transport/memory');
  const app=await import('./examples/'+name+'/app.js');
  const demo=name==='ai-agent'?app.createPanel():name==='ai-board'?null:
    await app.createDemo(name==='ai-search'?false:name==='ai-orchestration'?{pause:async()=>{}}:undefined);
  const cells=tier==='graphics',plain=tier==='plain';
  const profile=cells?'web':tier==='ansi16'||plain?'ansi':'modern';
  const caps=makeCaps(profile,tier==='indexed256'?{color:256}:{});
  const wire=new MemoryTransport({cols,rows,cells,caps});
  if (cells) wire.pixels={width:8,height:16};
  wire.reducedMotion=true;
  const session=new TerminalSession(wire,{plain});
  let ui;
  const running=runApp(session,view=>{
    ui=view;
    if (!demo) return app.runDemo(ui);
    const onKey=demo.onKey??(({key},{exit})=>{if(key.name==='f10') exit();});
    return runView(ui,demo.render,{onKey});
  });
  running.catch(()=>{});
  const bytes=[];
  function send(key) {
    wire.send(cells ? key.length===1?{name:'char',ch:key}:{name:key} : caps.encode(keys[key]??key));
  }
  async function see(want,...input) {
    for (const key of input) send(key);
    const deadline=performance.now()+5000;
    do {
      await Promise.race([turn(),running.then(()=>{throw Error('Early exit from '+name);})]);
      for (const frame of wire.take()) {
        if (cells) assert.ok(!frame.images?.length);
        else bytes.push(frame);
      }
      if (!ui?.screen) continue;
      const {fg,bg,ch}=ui.screen;
      const screen=ch.join('');
      if (session.reading && !session.queue.length && screen.includes(want)) {
        assert.ok([...fg,...bg].every(n=>n>=-1 && n<16),name+' ANSI 16 palette');
        return;
      }
      if (performance.now()>=deadline) throw Error(name+' '+tier+' expected '+want+' in '+screen);
      await delay(1);
    } while (performance.now()<deadline);
    throw Error(name+' '+tier+' missing '+want+' in '+ui?.screen.ch.join(''));
  }
  try {
    switch (name) {
      case 'ai-agent':
        await see('Offline scripted agent');
        await see('Header color is cyan.',...'show color','enter');
        break;
      case 'ai-board':
        await see('DAYBREAK');
        await see('LOCAL SOURCES',...'?radio swap','enter');
        await see('SOURCE S1','1');
        await see('Sunday radio swap');
        break;
      case 'ai-orchestration':
        await see('NIGHT SHIFT');
        await see('21:40','enter');
        assert.equal(demo.current().snapshot().status,'succeeded');
        break;
      case 'ai-search':
        await see('Keyword only');
        await see('Nightline Radio',...'radio','enter');
        break;
      case 'ai-vision':
        await see('Beacon at dusk');
        await see('Evening log','f2');
        await see('Last Light','f2');
        break;
      case 'ai-voice':
        await see('OFFLINE STORY');
        await see('Fog down to the water.',...'fog','enter');
        break;
      case 'ai-world':
        await see('LAST LIGHT');
        await see('DAY '+(demo.read().day+1),'d');
        break;
    }
    const {color,encoding,graphicsMode,graphicsDisabled,plain:isPlain,cells:isCells}=ui.capabilities;
    if (profile==='ansi') {
      const text=caps.decode(Buffer.concat(bytes));
      assert.ok(text.length);
      assert.doesNotMatch(text,/\x1b\[[\d;]*(?:38|48);[25];/);
      if (plain) assert.doesNotMatch(text,/\x1b/);
    }
    send(demo?'f10':'enter');
    const result=await running;
    if (!demo) assert.equal(result,'swap');
    return {tier,cols,rows,color,encoding,graphicsMode,graphicsDisabled,
      plain:isPlain,cells:isCells};
  } finally {
    session.close();
    demo?.dispose();
  }
}

async function consumer(names) {
  const results=[];
  for (const name of names) for (const tier of profiles) for (const [cols,rows] of [[40,14],[80,25]])
    results.push(await exercise(name,tier,cols,rows));
  console.log(JSON.stringify(results));
}

async function verify() {
  const {buildRuntimePackage,verifyRuntimePackage}=await import('../src/dev/runtime-package.js');
  const {presentationTier}=await import('@lowtolerance/taf');
  const temp=mkdtempSync(join(tmpdir(),'taf-ai-'));
  function stage(id,names) {
    const cwd=join(temp,id);
    const directory=join(cwd,'node_modules','@lowtolerance','taf');
    mkdirSync(dirname(directory),{recursive:true});
    const options={directory,apps:[id]};
    const built=buildRuntimePackage(options);
    assert.equal(verifyRuntimePackage(options).sha256,built.sha256);
    assert.ok(!built.exports.includes('./ai/copilot'));
    assert.ok(!built.exports.includes('./dev'));
    assert.ok(built.bytes<=(id==='ai-shared'?680000:555000),id+' runtime size');
    writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}');
    const source=new Set(names);
    if (source.has('ai-vision')) source.add('ai-world');
    for (const name of source) {
      const dir=join(cwd,'examples',name);
      mkdirSync(dir,{recursive:true});
      copyFileSync(join(root,'examples',name,'app.js'),join(dir,'app.js'));
    }
    copyFileSync(file,join(cwd,'check.mjs'));
    const data=JSON.parse(execFileSync(process.execPath,['check.mjs','--consumer',...names],
      {cwd,timeout:90000,encoding:'utf8'}));
    assert.equal(data.length,names.length*profiles.length*2);
    for (const result of data)
      assert.equal(result.plain?'plain':presentationTier(result,result.graphicsMode),result.tier);
    console.log(id,built.bytes,'bytes',built.files,'files',data.length,'sessions',built.sha256);
    return built.bytes;
  }
  try {
    for (const profile of ['core','ui','web']) {
      const directory=join(temp,profile);
      const report=buildRuntimePackage({directory,profile});
      assert.ok(!report.exports.some(name=>name==='./ai'||name.startsWith('./ai/')));
      assert.ok(!readdirSync(join(directory,'src')).includes('ai'));
      console.log(profile,report.bytes,'bytes, no AI modules');
    }
    const separate=apps.reduce((sum,app)=>sum+stage(app,[app]),0);
    const shared=stage('ai-shared',apps);
    assert.ok(shared<=separate*.2,'expected at least 80% saved in shared runtime files');
    console.log('Runtime bytes',JSON.stringify({separate,shared,saved:separate-shared,
      percent:Number(((1-shared/separate)*100).toFixed(2))}));
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
if (process.argv[2]==='--consumer') await consumer(process.argv.slice(3));
else await verify();
