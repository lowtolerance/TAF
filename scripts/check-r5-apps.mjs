// Copy this driver into each disposable consumer. Its app imports must resolve
// there, without development APIs, a workspace link or the checkout's cache.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {setImmediate as turn,setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const apps=['craft','physics-lab','game-studio','ashwing'];
const tiers=['ansi16','indexed256','truecolor','graphics'];
const file=fileURLToPath(import.meta.url);
const json=path=>JSON.parse(readFileSync(path,'utf8'));

async function play(name,slot) {
  const {TerminalSession}=await import('@lowtolerance/taf/session');
  const {runApp}=await import('@lowtolerance/taf/runtime');
  const {MemoryTransport}=await import('@lowtolerance/taf/transport/memory');
  const {makeCaps}=await import('@lowtolerance/taf/term/caps');
  const {default:app,playLab}=await import('./examples/'+name+'/app.js');
  const lab=name==='physics-lab' && await (await import('./examples/physics-lab/lab.js')).createLab();
  const room=name==='craft' && (await import('./examples/craft/room.js')).createRoom({automatic:false});
  const pixels=slot===3;
  const caps=makeCaps(['ansi','modern','modern','web'][slot],slot===1?{color:256}:{});
  const wire=new MemoryTransport({cols:80,rows:25,cells:pixels,caps});
  if (pixels) wire.pixels={width:8,height:16};
  wire.reducedMotion=true;
  let labels;
  const session=new TerminalSession(wire,{onSemantics:items=>{labels=items.map(item=>item.label).join(' ');}});
  const running=runApp(session,lab?ui=>playLab(ui,lab,{graphics:'web'}):room?ui=>app(ui,{room}):app);
  const send=ch=>wire.send(pixels?{name:'char',ch}:caps.encode(ch));
  const bytes=[];
  let lastImage;
  async function input(ch) {
    if (ch) send(ch);
    const deadline=performance.now()+5000;
    await Promise.race([turn(),running]);
    while (!session.reading || session.queue.length) {
      if (performance.now()>=deadline) throw Error(name+' failed to settle after '+ch);
      await Promise.race([delay(1),running.then(()=>{throw Error(name+' exited during input');})]);
    }
    for (const output of wire.take()) {
      if (pixels) lastImage=output.images?.[0];
      else bytes.push(output);
    }
  }
  try {
    await input();
    if (lab) await input('p'); // Stop time before entering the deterministic Breach scene.
    if (lab || name==='game-studio' || (pixels && name==='ashwing'))
      for(let i=0;i<slot;i++) await input('t');
    const routes={
      'craft':[['f',/Mined Crystal/],['i',/Crystal 1/],['1',/Made 4 Sand/],['i6e',/Sand x3.*Placed Sand/]],
      'physics-lab':[['m',/Breach 2D paused/],['d',/Breach 3D paused/]],
      'game-studio':[['n',/Tick 1/],['n',/Tick 2/],['b',/Tick 1/]],
      'ashwing':[['x',/SHOP/],['x',/FORGE.*Gold 2/],['x',/TRAIN/],['z',/DUEL/],['x',/Dragon 44/]],
    };
    for(const [keys,goal] of routes[name]) {
      for(const key of keys) await input(key);
      assert.match(labels,goal);
    }
    const {ch,fg,bg}=session.screen;
    const hash=createHash('sha256').update(JSON.stringify([ch,fg,bg,labels]));
    if (pixels) {
      assert.ok(lastImage?.pixels.length>0 && new Set(lastImage.pixels).size>16,name+' pixels');
      hash.update(lastImage.pixels);
      delete wire.pixels;
      wire.resize(80,25);
      await input();
      assert.ok(!lastImage,name+' pixel withdrawal');
      assert.match(labels,routes[name].at(-1)[1]);
    } else {
      const pens=[...fg,...bg],text=caps.decode(Buffer.concat(bytes));
      if (!slot) {
        assert.ok(fg.every(p=>p<16) && bg.every(p=>p<8));
        assert.match(text,/[▀▄█░▒▓]/);
        assert.doesNotMatch(text,/\x1b\[(?:\d+;)*(?:38|48);[25];|\x1b_G/);
      } else if (slot===1) {
        assert.ok(pens.some(p=>p>=16) && pens.every(p=>p<256));
        assert.match(text,/(?:38|48);5;\d+/);
        assert.doesNotMatch(text,/(?:38|48);2;\d+;/);
      } else {
        assert.ok(pens.some(p=>p>=256));
        assert.match(text,/(?:38|48);2;\d+;/);
      }
    }
    send('q');
    await running;
    return hash.digest('hex');
  } finally {
    session.close();
    await running.catch(()=>{});
    if (lab) lab.free();
    assert.equal(wire.listenerCount('data'),0);
  }
}

async function installed(names) {
  const results={};
  for(const name of names) {
    assert.ok(apps.includes(name));
    const frames=results[name]={};
    for(const [slot,tier] of tiers.entries()) frames[tier]=await play(name,slot);
  }
  console.log(JSON.stringify(results));
}

if(process.argv[2]==='--installed') await installed(process.argv.slice(3));
else await verify();

async function verify() {
  const {buildRuntimePackage,verifyRuntimePackage}=await import('../src/dev/runtime-package.js');
  const root=dirname(dirname(file));
  const tmp=mkdtempSync(join(tmpdir(),'taf-r5-'));
  const cli=process.env.npm_execpath || (process.platform==='win32' &&
    join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'));
  function npm(cwd,...args) {
    args.push('--offline','--ignore-scripts','--no-audit','--no-fund','--no-update-notifier',
      '--loglevel=error','--cache',join(tmp,'cache'));
    return execFileSync(cli?process.execPath:'npm',cli?[cli,...args]:args,
      {cwd,encoding:'utf8',timeout:60000});
  }
  const sizes={};
  function stage(id,names) {
    const cwd=join(tmp,id);
    mkdirSync(cwd);
    const built=buildRuntimePackage({apps:names,directory:join(cwd,'build')});
    const [pkg]=JSON.parse(npm(built.directory,'pack','--json','--pack-destination',cwd));
    const target=join(cwd,'run');
    mkdirSync(target);
    writeFileSync(join(target,'package.json'),JSON.stringify({private:true,type:'module'}));
    npm(target,'install','--no-save',join(cwd,pkg.filename));
    copyFileSync(file,join(target,'probe.mjs'));
    // The shared host has all four applications present even when only two
    // can launch. An incompatible runtime must fail on its missing export.
    for (const name of names.length===1?names:apps) cpSync(join(root,'examples',name),join(target,'examples',name),
      {recursive:true,filter:path=>path===join(root,'examples',name) || path.endsWith('.js')});
    const modules=join(target,'node_modules');
    const runtime=join(modules,'@lowtolerance/taf');
    const verified=verifyRuntimePackage({directory:runtime,apps:names});
    assert.equal(verified.sha256,built.sha256);
    assert.equal(verified.bytes,pkg.unpackedSize);
    const manifest=json(join(runtime,'package.json'));
    assert.deepEqual(manifest.tafRuntime.apps,[...names].sort());
    assert.deepEqual(Object.keys(manifest.exports),built.exports);
    const physics=names.includes('physics-lab'),craft=names.includes('craft');
    const desk=names.includes('game-studio'),rpg=names.includes('ashwing');
    for (const [path,wanted] of Object.entries({
      'physics':physics,'3d':physics,'2d':desk||rpg,'voxel':craft||physics,
      'voxel/viewport.js':craft,'game/studio.js':desk,'game/inventory.js':rpg,
      'game/index.js':false,'game/multiplayer.js':false,'dev':false,'testing':false,
    })) assert.equal(existsSync(join(runtime,'src',path)),wanted,id+' / '+path);
    for(const key of ['./game','./dev','./testing','./game/multiplayer'])
      assert.ok(!Object.hasOwn(manifest.exports,key),id+' / '+key);
    const solvers=physics?['@dimforge/rapier2d-compat','@dimforge/rapier3d-compat']:[];
    assert.deepEqual(Object.keys(manifest.peerDependencies??{}).sort(),solvers);
    for(const peer of solvers){
      const src=join(root,'node_modules',peer);
      assert.equal(json(join(src,'package.json')).version,manifest.peerDependencies[peer]);
      cpSync(src,join(modules,peer),{recursive:true});
    }
    assert.equal(existsSync(join(modules,'@dimforge')),physics);
    sizes[id]={files:pkg.entryCount,bytes:pkg.unpackedSize,tgz:pkg.size};
    return {target,names};
  }

  // Each launch gets its own module graph, including after a rollback.
  const launch=({target,names})=>JSON.parse(execFileSync(process.execPath,
    ['probe.mjs','--installed',...names],{cwd:target,encoding:'utf8',timeout:60000,stdio:'pipe'}));
  const reference={};
  try {
    for(const name of apps) Object.assign(reference,launch(stage(name,[name])));
    const pair=stage('pair',['game-studio','ashwing']),all=stage('shared',apps);
    assert.ok(sizes.shared.bytes<apps.reduce((n,key)=>n+sizes[key].bytes,0));
    // Model a host swapping a single immutable selection. Check both old
    // callers on failed upgrade, all callers after promotion, then roll back.
    let selected;
    function activate(release,names) {
      const trace=launch({...release,names});
      for(const name of names) assert.deepEqual(trace[name],reference[name],name);
      selected=release;
    }
    const original={'game-studio':reference['game-studio'],ashwing:reference.ashwing};
    activate(pair,pair.names);
    assert.throws(()=>activate(pair,apps),error=>
      /ERR_PACKAGE_PATH_NOT_EXPORTED/.test(error.stderr) && error.stderr.includes('./voxel'));
    assert.equal(selected,pair);
    assert.deepEqual(launch(selected),original);
    activate(all,apps);
    assert.equal(selected,all);
    activate(pair,pair.names);
    assert.equal(selected,pair);
    assert.deepEqual(launch(selected),original);
    const digest=createHash('sha256').update(JSON.stringify(reference)).digest('hex');
    console.log(JSON.stringify({os:process.platform,node:process.version,apps,tiers,sizes,
      separateAndShared:true,rollback:true,sha256:digest}));
  } finally {
    rmSync(tmp,{recursive:true,force:true,maxRetries:3});
  }
}
