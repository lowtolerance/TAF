// Check package exports from outside the checkout, with no runtime dependencies.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'taf-consumer-'));
const npm = (cwd, ...args) => execFileSync(process.execPath, [
  process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--no-audit',
  '--no-fund', '--cache', join(dir, 'cache'),
], { cwd, encoding:'utf8' });

try {
  const [pkg] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', dir));
  const files = new Set(pkg.files.map(entry => entry.path));
  for (const name of ['examples/lantern-run/app.js',
      'docs/ai-1.8.md','src/ai/index.js','src/ai/index.d.ts','src/ai/memory.js','src/ai/memory.d.ts',
      'src/ai/local.js','src/ai/local.d.ts','src/ai/ui.js','src/ai/ui.d.ts',
      'src/ai/local-stream.js','src/ai/transcript.js','src/ai/citations.js','src/ai/board-values.js',
      'src/ai/board.js','src/ai/board.d.ts','src/ai/board-ui.js','src/ai/board-ui.d.ts','docs/ai-board.md','examples/ai-board/app.js',
      'src/ai/guide.js','src/ai/guide.d.ts',
      'src/ai/ask.js','src/ai/ask.d.ts','src/ai/reviewed.js',
      'src/ai/orchestration.js','src/ai/orchestration.d.ts','examples/ai-orchestration/app.js',
      'src/ai/agent.js','src/ai/agent.d.ts','src/ai/approval.js','src/ai/approval.d.ts','examples/ai-agent/app.js',
      'src/ai/search-store.js','src/ai/evidence.js','examples/ai-search/app.js',
      'src/ai/world.js','src/ai/world.d.ts','src/ai/world-state.js','examples/ai-world/app.js',
      'src/dev/copilot.js','src/dev/copilot-analysis.js','src/ai/copilot.js','src/ai/copilot.d.ts',
      'examples/ai-voice/app.js','examples/ai-vision/app.js',
      ...['vision','vision-ui','vision-image','vision-extract','vision-local'].flatMap(name=>['src/ai/'+name+'.js','src/ai/'+name+'.d.ts']),
      ...['search','embeddings','search-ui','voice','voice-ui','voice-local','voice-browser','voice-windows','voice-linux'].flatMap(name=>['src/ai/'+name+'.js','src/ai/'+name+'.d.ts']),
      'src/dev/copilot-sdk.js','docs/integration-r5.md','docs/integration-1.8-r3.md',
      'src/core/index.js','src/core/index.d.ts','src/ui/index.js','src/ui/index.d.ts',
      'src/ui/interactive.js','src/ui/interactive.d.ts','src/graphics/index.js','src/graphics/index.d.ts',
      'src/dev/runtime-package.js','src/dev/runtime-package.d.ts','src/dev/terminal-build.js','src/dev/build-service.js',
      'src/ui/tier-grid.js','src/ui/tier-grid.d.ts','docs/voxel.md',
      ...['index.js','index.d.ts','world.js','world.d.ts','viewport.js','motion.js','daylight.js','wildlife.js'].map(f=>'src/voxel/'+f),
      ...['app','board','room','store','hud','run','host'].map(f=>'examples/craft/'+f+'.js'),
      ...['controller','animator','rig','multiplayer','replication','spatial','generation','persistent','sqlite-store','async-play','competition','blocks',
        'studio','studio-project','studio-sim','combat','inventory','abilities','status','quests','dialogue','economy','progression','factions','crafting'].flatMap(name=>[
        'docs/game-'+name+'.md','src/game/'+name+'.js','src/game/'+name+'.d.ts']),
      'src/game/server.js','src/game/server.d.ts','src/game/game-data.js',
      ...['app','art','desk','panel','page'].map(file=>'examples/game-studio/'+file+'.js'),
      'examples/ashwing/app.js','examples/ashwing/art.js','examples/ashwing/run.js',
      'examples/tidepost/app.js','examples/tidepost/art.js','examples/tidepost/harbor.js',
      'examples/echo-vault/app.js','examples/echo-vault/art.js','examples/echo-vault/vault.js',
      'examples/roofline/app.js','examples/roofline/course.js','examples/roofline/art.js',
      'docs/game-ai.md','docs/game-behavior.md','docs/game-navigation.md','docs/game-perception.md',
      'examples/night-watch/app.js','examples/night-watch/simulation.js','examples/night-watch/art.js',
      'docs/game-world.md','docs/game-assets.md','examples/star-ferry/app.js',
      ...['game','2d','platformer','levels'].flatMap(folder=>['src/'+folder+'/index.js','src/'+folder+'/index.d.ts','docs/'+folder+'.md']),
      'src/physics/index.js','src/physics/index.d.ts','docs/physics.md','examples/physics-lab/app.js',
      'src/3d/index.js','src/3d/index.d.ts','docs/scene3d.md','examples/scene3d/app.js','src/term/effects.js','src/term/effects.d.ts','src/dev/web/effect-preview.js','docs/terminal-fonts.md','docs/midi.md','docs/touch.md','docs/editing.md','src/services/share.js','src/services/midi.js','src/web/midi.js','src/ui/history.js','docs/client-negotiation.md','docs/w10-ecosystem.md','docs/deep-links.md','docs/roadmap-1.6.md','src/term/client.js','src/term/client.d.ts','docs/fixed-step.md','docs/input-1.6.md','docs/sprites.md','docs/tick-audio.md','docs/exchanges.md','src/ui/bitmap.js','src/ui/bitmap.d.ts','src/session/bitmap.js','examples/bitmap/app.js','examples/bitmap/run.js','src/ui/tilemap.js','src/ui/tilemap.d.ts','src/game/tick-audio.js','src/game/view-loop.js','src/ui/actions.js','LICENSE','CHANGELOG.md','docs/release.md','docs/live.md','src/runtime/live.js','src/runtime/process.js','src/runtime/process.d.ts','docs/foundations.md','docs/panels.md','src/jsx-runtime.d.ts','src/jsx-dev-runtime.d.ts','src/index.d.ts',
      'docs/studio.md','examples/studio/app.js','examples/studio/app.jsx','examples/studio/project.js',
      ...['host','jobs','job-worker','review','preview','previews','admission','scheduling','inspect'].map(name=>'examples/studio/'+name+'.js'),'src/dev/embedded.js','src/dev/embedded.d.ts',
      'src/dev/sources.js','src/dev/sources.d.ts','src/dev/project-worker.js',
      'docs/graphics.md','docs/bitmap.md','examples/light-table/app.js','examples/light-table/app.jsx',
      ...['ui/brushes','ui/composite','term/bitmap'].flatMap(path=>['src/'+path+'.js','src/'+path+'.d.ts']),
      'docs/agents.md','src/dev/api.d.ts','src/dev/capture.js','src/dev/checks.js','src/dev/qualify.js',
      'src/dev/components.json','src/dev/exports.json','src/dev/schemas.js','src/dev/diagnostics.js','src/dev/templates/AGENTS.md',
      'docs/intents.md','src/intents/router.js','src/intents/contracts.js',
      ...['intents/index','intents/exchange','ui/link','ui/routes'].flatMap(path=>['src/'+path+'.js','src/'+path+'.d.ts']),
      'docs/security.md','src/runtime/scope.js','src/registry/signed.js','src/security/admission.js','src/security/host.js',
      ...['index','audit','publishers','resources'].flatMap(name=>['src/security/'+name+'.js','src/security/'+name+'.d.ts']),
      'src/dev/registry.js','src/registry/paths.js','docs/registry.md','src/services/versions.js',
      ...['index','resolve','snapshot'].flatMap(name=>['src/registry/'+name+'.js','src/registry/'+name+'.d.ts']),
      'src/packages/plan.js','src/packages/inventory.js','src/packages/inventory.d.ts',
      'src/packages/policy.js','src/packages/policy.d.ts','src/packages/store.js','src/packages/store.d.ts','src/packages/files.js','src/packages/archive.js',
      'docs/responsive.md','src/ui/flow.js','src/ui/reflow.js','src/ui/responsive.js','src/ui/responsive.d.ts',
      'docs/animation.md','examples/harbor/coast.js','src/ui/motion-audio.js','examples/harbor/app.js','examples/harbor/app.jsx','src/ui/animation.js','src/ui/animation.d.ts',
      'src/ui/frames.js','src/ui/frames.d.ts','src/ui/particles.js','src/ui/particles.d.ts',
      'docs/audio.md','src/dev/audio.js','src/ui/audio.js','src/ui/audio.d.ts','docs/semantics.md','docs/localization.md','docs/translation-tools.md','src/dev/locales.js',
      'src/session/plain.js','src/ui/locale.js','src/ui/locale.d.ts','src/ui/semantics.js','src/ui/semantics.d.ts',
      'src/services/locale-packs.js','src/services/locale-packs.d.ts','src/services/json.js',
      ...['catalog','reader','workbench'].flatMap(app=>['en','es'].map(tag=>'examples/'+app+'/locales/'+tag+'.json')),
      'src/transport/ssh.js','src/transport/ssh.d.ts','docs/ssh.md',
      'src/dev/packages.js','src/dev/templates/jsx/taf.json','docs/packages.md','docs/package-cli.md','docs/catalog.md',
      'examples/catalog/app.jsx','examples/catalog/app.js','src/ui/components.js','src/ui/components.d.ts','src/ui/focus.js','src/ui/focus.d.ts','src/dev/inspect.js',
      'docs/components.md','docs/focus.md','docs/workbench.md','examples/workbench/app.jsx','examples/workbench/app.js',
      'src/ui/diagnostics.js','src/ui/diagnostics.d.ts','src/dev/web/percussion.js','src/dev/preview-audio.js',
      'src/dev/templates/jsx/app.jsx','src/dev/templates/jsx/Counter.jsx','src/dev/templates/jsx/check.mjs','src/dev/templates/jsx/tsconfig.json',
      'examples/stepdeck/app.js','examples/stepdeck/app.jsx','examples/stepdeck/clock.js',
      'examples/components/cell-grid.js','examples/components/cell-grid.jsx','examples/surface/app.js',
      'src/ui/view.d.ts','src/ui/timeline.d.ts','src/ui/timeline.js','src/ui/motion.js','src/ui/motion-layout.js',
      'src/session/presentation.js','examples/animation/app.js','examples/animation/app.jsx','examples/checklist/app.js','docs/views.md','docs/widgets.md',
      'src/ui/theme.d.ts','examples/logbook/app.js','docs/data-entry.md',
      'docs/development.md','examples/horizon/app.js','src/dev/cli.js','src/dev/worker.js',
      'docs/declarative.md','src/ui/workspace.js','src/ui/workspace.d.ts','examples/harbor-office/app.js','src/ui/game.js','src/ui/game.d.ts','examples/game/app.js','src/ui/social.js','src/ui/social.d.ts','examples/social/app.js','src/ui/visualizations.js','examples/charts/app.js',
      'docs/sqlite.md','examples/sqlite/app.js','src/sqlite/app.js','src/sqlite/app.d.ts','src/sqlite/runner.js','src/sqlite/database.js',
      'src/dev/web/index.html','src/dev/web/client.js','src/dev/web/style.css','src/dev/web/mark.svg'])
    assert.ok(files.has(name), name);
  for (const path of files)
    assert.match(path, /^(src\/|examples\/|packages\/taf-indexed\/(index|negotiation)\.(mjs|d\.mts)$|packages\/taf-rbi\/((encoder|paint|player|transport|wire)\.mjs|LICENSE)$|docs\/(ai-1\.8|ai-board|integration-r5|integration-1\.8-r3|game|game-persistent|game-sqlite-store|game-async-play|game-competition|game-blocks|game-combat|game-inventory|game-abilities|game-status|game-quests|game-dialogue|game-economy|game-progression|game-factions|game-studio|game-studio-project|game-studio-sim|game-crafting|game-generation|game-spatial|game-multiplayer|game-replication|game-controller|game-animator|game-rig|game-ai|game-behavior|game-navigation|game-perception|game-world|game-assets|2d|platformer|levels|physics|voxel|scene3d|scene3d-obj|scene3d-sequence|web|editing|touch|midi|declarative|terminal-fonts|client-negotiation|w10-ecosystem|sprites|tick-audio|exchanges|fixed-step|input-1\.6|sdk|agents|studio|graphics|bitmap|rbi|intents|security|registry|roadmap-1\.5|roadmap-1\.6|deep-links|views|responsive|animation|audio|localization|semantics|translation-tools|packages|package-cli|catalog|ssh|components|focus|workbench|widgets|data-entry|development|sqlite|release|live|foundations|panels)\.md$|LICENSE$|CHANGELOG\.md$|README\.md$|package\.json$)/);

  writeFileSync(join(dir,'package.json'), '{"private":true,"type":"module"}');
  npm(dir, 'install', '--no-save', join(dir,pkg.filename));
  const installed = join(dir,'node_modules','@lowtolerance','taf');
  // This project has no Rapier installation. Exercise the installed sample,
  // including the renderer, controller, search and independent replay.
  execFileSync(process.execPath,['--input-type=module','-e',`
    import {createGame,packGameAssets,loadGameAssets} from '@lowtolerance/taf/game';
    import {createWorld as terrain,createVoxelViewport,createPlayer} from '@lowtolerance/taf/voxel';
    import * as worldOnly from '@lowtolerance/taf/voxel/world';
    import {createCraftBoard} from './node_modules/@lowtolerance/taf/examples/craft/board.js';
    import {openStore} from './node_modules/@lowtolerance/taf/examples/craft/store.js';
    import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
    if (terrain!==worldOnly.createWorld || 'createVoxelViewport' in worldOnly) throw Error('Unexpected voxel exports');
    const blocks=terrain(1701), miner=createPlayer(blocks);
    const view=createVoxelViewport({reuseTerrain:true});
    view.render(blocks,miner);
    view.render(blocks,miner);
    if (view.terrainStats.hits!==1) throw Error('Packed terrain reuse failed');
    const board=createCraftBoard({automatic:false,store:openStore(':memory:')});
    const play=ui=>board.play(ui,{id:'fixture'});
    const mined=await captureApp(play,{profile:'ansi',steps:[{key:'f'},{key:'q'}]});
    const bag=await captureApp(play,{profile:'ansi',plain:true,steps:[{key:'i'}]});
    assertCleanCapture(mined);
    assertCleanCapture(bag);
    if (!bag.text.includes('Crystal 1') || !board.close()) throw Error('Packed Craft restore failed');
    import './node_modules/@lowtolerance/taf/examples/star-ferry/app.js';
    import './node_modules/@lowtolerance/taf/examples/night-watch/app.js';
    import {replayGame} from '@lowtolerance/taf/game/multiplayer';
    import {expedition} from './node_modules/@lowtolerance/taf/examples/echo-vault/vault.js';
    import {openGameStore} from '@lowtolerance/taf/game/sqlite-store';
    import {tidepost} from './node_modules/@lowtolerance/taf/examples/tidepost/harbor.js';
    import './node_modules/@lowtolerance/taf/examples/tidepost/app.js';
    import './node_modules/@lowtolerance/taf/examples/game-studio/app.js';
    import {createEditor,createSimulation,writeProject,readProject} from '@lowtolerance/taf/game/studio';
    const desk=createEditor();
    desk.paint(0,0,'*');
    const sim=createSimulation(readProject(writeProject(desk.project)));
    if (sim.step().tick!==1 || !sim.rewind() || sim.frame.tick!==0) throw Error('Packed Studio replay failed');
    import './node_modules/@lowtolerance/taf/examples/ashwing/app.js';
    import {start,choose,recommend} from './node_modules/@lowtolerance/taf/examples/ashwing/run.js';
    let run=start();
    for (let i=0;i<40 && run.stage!=='end';i++) run=choose(run,recommend(run));
    if (run.stage!=='end' || run.enemy!==0) throw Error('Packed campaign failed');
    const db=openGameStore(':memory:');
    let port=tidepost(db);
    for(let i=0;i<40 && port.read().next;i++){
      if(!port.act(port.read().next)) throw Error('Packed handoff failed');
      if(port.read().next==='next'){port.close();port=tidepost(db);}
    }
    if(port.read().notice!=='Sol lit your beacon') throw Error('Packed mail failed');
    port.close();
    db.close();
    const trip=expedition(17);
    for (let i=0;i<100 && trip.state.meta.safe<4;i++) trip.turn();
    const replay=replayGame(trip.recording(),trip.level.rules);
    if (replay.meta.safe!==4 || replay.tick!==trip.state.tick ||
        !trip.level.sonar(trip.state.entities[0]).some(x=>x!==0)) throw Error('Packed expedition failed');
    trip.close();
    import roofline from './node_modules/@lowtolerance/taf/examples/roofline/app.js';
    import {createAnimator,createRig,createTileController} from '@lowtolerance/taf/game';
    const runner=createTileController({tile:(_,row)=>row>=1 ? '#' : ' ',y:2});
    const animation=createAnimator({initial:'walk',clips:{
      walk:{frames:[{ticks:2,pose:{arm:0},event:'step'}]},
    }});
    const stride=animation.step(animation.start(),{clip:runner.step({right:true}).motion});
    const rig=createRig({bones:[{name:'arm',length:2}]});
    if (typeof roofline!=='function' || stride.events[0]?.name!=='step' ||
        rig.forward(stride.pose).arm.endX!==2) throw Error('Packed character animation failed');
    import {createWatch} from './node_modules/@lowtolerance/taf/examples/night-watch/simulation.js';
    const watch=createWatch();
    watch.move('wait');
    if (watch.game.world.tick!==1) throw Error('Packed AI example failed');
    const assets=loadGameAssets(packGameAssets({version:1,sprites:{player:{glyph:'@',fg:14}}}));
    const game=createGame({scenes:{start:{entities:[{components:{sprite:'player'}}]}}});
    game.enter('start');
    const [id]=game.world.query('sprite');
    if (assets.cell(game.world.get(id,'sprite')).glyph!=='@') throw Error('Packed game test failed');
    import {findPath} from './node_modules/@lowtolerance/taf/examples/lantern-run/app.js';
    if (findPath().status!=='solved') throw Error('Packed route test failed');
  `],{cwd:dir,timeout:15000});
  const manifest = JSON.parse(readFileSync(join(installed,'package.json'),'utf8'));
  const lock = JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
  assert.equal(manifest.version, lock.version);
  assert.equal(manifest.version, lock.packages[''].version);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.private, true);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  assert.equal(manifest.bin.taf,'src/dev/cli.js');

  copyFileSync(join(root,'scripts/fixtures/actions.js'),join(dir,'actions.js'));
  writeFileSync(join(dir,'probe.mjs'),`
    import assert from 'node:assert/strict';
    import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
    import {indexedDisplay} from '@lowtolerance/taf/term/indexed';
    import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
    import {TerminalSession} from '@lowtolerance/taf/session';
    const terminal = new TerminalSession(new MemoryTransport());
    const image = indexedDisplay(terminal);
    assert.equal(image.present({width:320,height:200,indices:new Uint8Array(64000),palette:new Uint8Array(768)}),'blocks');
    terminal.close();
    import actions from './actions.js';
    import pulse from './node_modules/@lowtolerance/taf/examples/pulse-lab/src/app.js';
    for (const profile of ['ansi','modern','web']) {
      const keys=await captureApp(actions,{profile,mouse:false,
        steps:[{key:'left'},{key:'space'},{key:'escape'}]});
      assertCleanCapture(keys);
      assert.equal(keys.result,2);
      assert.match(keys.text,/- - tap fire 2/);
      const report=await captureApp(pulse,{profile,debug:true,mouse:false,
        steps:[{key:'left'},{key:'space'},{advance:200}]});
      assertCleanCapture(report);
      assert.match(report.text,/Probe 7,3  Ping 200ms/);
      assert.equal(report.debug.frame.simulation.tick,4);
      assert.ok(report.debug.events.some(e=>e.kind==='frame' && e.tick===4));
    }
    console.log('Installed JS action map and Pulse Lab debug parity passed.');
  `);
  execFileSync(process.execPath,['probe.mjs'],{cwd:dir,stdio:'inherit',timeout:10000});

  // Resolve TAF exclusively from the packed install. Borrow the compiler
  // and ambient Node and provider declarations from the checkout.
  const fixtures = ['game.ts','client.ts','media.ts','fixed-step.ts','graphics.ts','developer.ts','security.ts','intents.ts','packages.ts','providers.ts','foundations.ts','combined.ts','motion-pointer.ts'].map(name => {
    const file = join(dir,name);
    copyFileSync(join(root,'scripts/fixtures',name), file);
    return file;
  });
  // 1.2 (a7997d0) only appended live-update checks to the 1.1 consumer
  // (1d3bb92). Run each exact snapshot without Git history or a second copy.
  const stable = readFileSync(join(root,'scripts/fixtures/consumer.ts'),'utf8').replaceAll('\r\n','\n');
  for (const [version,source,digest] of [
    ['1.1', stable.split('\nimport { createLiveResource,')[0], '4d78e850166312cd5599a87f5f0554b7acab8508d1449444860885e486347c58'],
    ['1.2', stable, '5c873e3a95bdd81cb98edadba09d2cd655a08eda894811769a3ea3934e118279'],
  ]) {
    assert.equal(createHash('sha256').update(source).digest('hex'),digest,'Changed '+version+' consumer');
    const file = join(dir,'consumer-'+version+'.ts');
    writeFileSync(file,source);
    fixtures.push(file);
  }
  const program = ts.createProgram(fixtures, {
    target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.NodeNext, verbatimModuleSyntax:true,
    lib:['lib.es2022.d.ts'], types:['node'], typeRoots:[join(root,'node_modules/@types')],
    strict:true, noEmitOnError:true,
  });
  const emitted = program.emit();
  const host = ts.createCompilerHost(program.getCompilerOptions());
  assert.equal(ts.formatDiagnostics(emitted.diagnostics,host), '');
  assert.equal(emitted.emitSkipped, false);
  for (const script of ['game.js','consumer-1.1.js','consumer-1.2.js','foundations.js','motion-pointer.js','graphics.js','fixed-step.js','media.js'])
    execFileSync(process.execPath,[script],{cwd:dir,stdio:'inherit',timeout:10000});
  console.log('Verified unmodified TAF 1.1 and 1.2 consumers and the 1.3 byte and cell application.');

  mkdirSync(join(dir,'fixtures'));
  for (const name of ['intent-host.mjs','tar.mjs']) copyFileSync(join(root,'scripts/fixtures',name),join(dir,'fixtures',name));
  writeFileSync(join(dir,'check-intents.mjs'),`
    import {intentHost} from './fixtures/intent-host.mjs';
    import {apps,intents,exercise} from './intents.js';
    const signed = intentHost({apps,intents});
    try { await exercise(signed.host); } finally { signed.close(); }
  `);
  execFileSync(process.execPath,['check-intents.mjs'],{cwd:dir,stdio:'inherit',timeout:20000});
  copyFileSync(join(root,'scripts/check-agent-intents.mjs'),join(dir,'check-agent-intents.mjs'));
  const handoff = JSON.parse(execFileSync(process.execPath,['check-agent-intents.mjs'],{cwd:dir,encoding:'utf8',timeout:20000}));
  assert.equal(handoff.ok,true);
  assert.deepEqual(handoff.checks.map(c=>c.profile),['ansi','web']);
  assert.ok(handoff.checks.every(c=>c.step===1 && c.code==='INTENT_DENIED' && c.replayed && c.controlDenied && c.active===0));
  console.log('Installed W9 verified denied intent, repair, replay and unchanged access policy on ANSI and web.');

  // First prove core alone. Then install the separate peer beside the same
  // core archive using an empty cache, with no compiler on the runtime path.
  const [kit] = JSON.parse(npm(join(root,'packages','kit'),'pack','--json','--pack-destination',dir));
  assert.equal(kit.version,pkg.version);
  for (const path of ['taf.json','index.js','index.d.ts','split.jsx','navigation.jsx','document.jsx','example/app.js','example/workspace.jsx','example/workspace.js'])
    assert.ok(kit.files.some(f => f.path === path),path);
  npm(dir,'install','--no-save',join(dir,pkg.filename),join(dir,kit.filename));
  const components = join(dir,'components.tsx');
  copyFileSync(join(root,'scripts/fixtures/components.tsx'),components);
  const kitFixture = join(dir,'kit.tsx');
  copyFileSync(join(root,'scripts/fixtures/kit.tsx'),kitFixture);
  execFileSync(process.execPath,['node_modules/@lowtolerance/taf-kit/example/check.mjs'],{cwd:dir,stdio:'inherit',timeout:15000});

  // UI-only consumers need neither Node nor DOM declarations. Exercise both
  // automatic JSX runtimes against the installed package and its exports.
  const responsive = join(dir,'responsive.tsx');
  copyFileSync(join(root,'scripts/fixtures/responsive.tsx'),responsive);
  const panel = join(dir,'panel.tsx');
  copyFileSync(join(root,'scripts/fixtures/panel.tsx'),panel);
  for (const mode of ['ReactJSX','ReactJSXDev']) {
    const outDir = join(dir,mode);
    const ui = ts.createProgram([panel,kitFixture,components,responsive], {
      ...program.getCompilerOptions(), types:[], typeRoots:[], outDir,
      jsx:ts.JsxEmit[mode], jsxImportSource:'@lowtolerance/taf',
    });
    const result = ui.emit();
    assert.equal(ts.formatDiagnostics(result.diagnostics,host),'');
    assert.equal(result.emitSkipped,false);
    execFileSync(process.execPath,[join(outDir,'panel.js')],{cwd:dir,stdio:'inherit',timeout:10000});
    execFileSync(process.execPath,[join(outDir,'kit.js')],{cwd:dir,stdio:'inherit',timeout:10000});
    execFileSync(process.execPath,[join(outDir,'components.js')],{cwd:dir,stdio:'inherit',timeout:10000});
    execFileSync(process.execPath,[join(outDir,'responsive.js')],{cwd:dir,stdio:'inherit',timeout:10000});
    console.log('Verified '+mode+' panel, surface, component lifetimes and JSX kit with keyboard and pointer input.');
  }

  const cli = (...args) => execFileSync(process.execPath,[join(installed,manifest.bin.taf),...args], {
    cwd:dir, encoding:'utf8', timeout:30000,
    env:{...process.env, npm_config_cache:join(dir,'cache'), npm_config_offline:'true'},
  });
  assert.equal(cli('--version').trim(),manifest.version);
  assert.match(cli('--help'),/taf sqlite/);
  const aiRuntime=['runtime','ai-demos','--app','ai-shared','--json'];
  const demos=JSON.parse(cli(...aiRuntime)).runtime;
  assert.equal(demos.apps.length,7);
  assert.ok(demos.exports.includes('./ai/board-ui') && !demos.exports.includes('./ai/copilot'));
  assert.deepEqual(JSON.parse(cli(...aiRuntime,'--verify')).runtime,demos);
  const review=JSON.parse(cli('copilot','--demo','--runtime','ai-demos','--json'));
  assert.equal(review.sdk.status,'verified');
  assert.equal(review.sdk.runtimeSha256,demos.sha256);
  assert.ok(review.findings.some(f=>f.fix?.after.includes('Button')));
  const appRuntime=['runtime','installed-runtime','--app','craft','--app','game-studio','--json'];
  const builtRuntime=JSON.parse(cli(...appRuntime)).runtime;
  assert.ok(builtRuntime.exports.includes('./voxel') && builtRuntime.exports.includes('./game/studio'));
  assert.ok(!builtRuntime.exports.includes('./physics'));
  assert.deepEqual(JSON.parse(cli(...appRuntime,'--verify')).runtime,builtRuntime);
  assert.match(cli('create','reader project','--template','reader'),/npm test/);
  const reader = join(dir,'reader project');
  assert.match(cli('check',join(reader,'taf.json')),/example[.]reader@0[.]1[.]0/);
  const english = join(reader,'src/locales/en.json');
  assert.match(cli('locale','check',english,join(reader,'src/locales/es.json'),'--locale','es'),/Valid es/);
  const expanded = JSON.parse(cli('locale','pseudo',english));
  assert.deepEqual(Object.keys(expanded).sort(),Object.keys(JSON.parse(readFileSync(english,'utf8'))).sort());
  npm(reader,'ci');
  const [readerPkg] = JSON.parse(npm(reader,'pack','--json','--pack-destination',dir));
  execFileSync(process.execPath,['packages.js',kit.filename,readerPkg.filename],{cwd:dir,stdio:'inherit',timeout:20000});
  execFileSync(process.execPath,['security.js',readerPkg.filename],{cwd:dir,stdio:'inherit',timeout:20000});
  console.log('Verified local package installation, approved kit and Reader launches, revocation and rollback on CP437 and cells.');
  assert.match(npm(reader,'test'),/example[.]reader@0[.]1[.]0/);
  // Check the exact files delivered to a new developer, including the
  // exported result, command callbacks and headless transport fixture.
  const starterProgram = ts.createProgram(['app.js','check.mjs'].map(name=>join(reader,'src',name)), {
    ...program.getCompilerOptions(), allowJs:true, checkJs:true, resolveJsonModule:true, noEmit:true,
  });
  assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(starterProgram),host), '');
  cli('create','generated');
  // Move the project and reinstall from its lockfile and vendored archive.
  const starter = join(dir,'moved');
  renameSync(join(dir,'generated'),starter);
  npm(starter,'ci');
  const local = join(starter,'node_modules','@lowtolerance','taf');
  assert.equal(JSON.parse(readFileSync(join(local,'package.json'))).version,manifest.version);
  assert.equal(readFileSync(join(local,'src/dev/web/client.js'),'utf8'),
    readFileSync(join(installed,'src/dev/web/client.js'),'utf8'));
  writeFileSync(join(starter,'verify.mjs'), `
    import assert from 'node:assert/strict';
    import app from './src/app.js';
    import { TerminalSession } from '@lowtolerance/taf/session';
    import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
    import { runApp } from '@lowtolerance/taf/runtime';
    const transport = new MemoryTransport({cells:true});
    const session = new TerminalSession(transport);
    try {
      const done = runApp(session,app);
      for (const name of ['enter','tab','enter']) transport.send({name});
      assert.equal(await done,1);
      assert.ok(transport.take().some(frame => frame.ch.join('').includes('Count  1')));
    } finally { session.close(); }
  `);
  execFileSync(process.execPath,['verify.mjs'],{cwd:starter,stdio:'inherit',timeout:10000});

  // Compile here, execute in the standalone consumer. Exercise all three
  // import paths including the key-after-spread fallback from TypeScript.
  const fixture = readFileSync(join(root,'test/jsx/example.tsx'),'utf8');
  for (const mode of ['ReactJSX','ReactJSXDev']) {
    const { outputText } = ts.transpileModule(fixture, {
      fileName:'example.tsx',
      compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext,
        jsx:ts.JsxEmit[mode], jsxImportSource:'@lowtolerance/taf'},
    });
    writeFileSync(join(dir,mode+'.mjs'),outputText);
  }
  writeFileSync(join(dir,'check.mjs'), `
    import assert from 'node:assert/strict';
    import { draw } from '@lowtolerance/taf/ui/draw';
    import { Screen } from '@lowtolerance/taf/term/screen';
    import { runApp } from '@lowtolerance/taf/runtime';
    import { TerminalSession } from '@lowtolerance/taf/session';
    import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
    import { createView, run, Menu, Panel, createElement as h } from '@lowtolerance/taf';
    import sqlite from '@lowtolerance/taf/sqlite';
    import { logbook } from './node_modules/@lowtolerance/taf/examples/logbook/app.js';
    import stepdeck from './node_modules/@lowtolerance/taf/examples/stepdeck/app.js';
    import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics';
    import { checklist } from './node_modules/@lowtolerance/taf/examples/checklist/app.js';
    import { gallery } from './node_modules/@lowtolerance/taf/examples/tinycode/gallery.js';
    for (const mode of ['ReactJSX','ReactJSXDev']) {
      const {tile, spread} = await import('./'+mode+'.mjs');
      const s = new Screen(6,3);
      draw(s,tile());
      assert.equal(s.ch.join(''),'┌────┐│Hi  │└────┘');
      assert.equal(spread({key:'a'}).key,'b');
    }
    assert.equal(typeof run,'function');
    const view = createView();
    const screen = new Screen(20,6);
    let choice;
    view.draw(screen,h(Panel,{center:true},h(Menu,{items:['A','B'],onActivate:e => { choice = e.value; }})));
    await view.dispatch({name:'down'});
    await view.dispatch({name:'enter'});
    assert.equal(choice,1);
    const t = new MemoryTransport({cells:true});
    const session = new TerminalSession(t);
    try {
      const result = runApp(session, gallery);
      for (const ch of ['enter','s','escape','escape','q'])
        t.send(ch.length === 1 ? {name:'char',ch} : {name:ch});
      assert.equal(await result, 0);
      assert.ok(t.take().some(frame => frame.ch.join('').includes('SOURCE')));
      const tasks = runApp(session, checklist);
      for (const name of ['down','enter','escape']) t.send({name});
      assert.equal((await tasks)[1].done,true);
      assert.ok(t.take().some(frame => frame.ch.join('').includes('2 / 4 complete')));
      const stats = createViewDiagnostics();
      const deck = runApp(session, stats.track(stepdeck));
      for (const name of ['f2','down','enter','right','enter','escape']) t.send({name});
      const beat = await deck;
      assert.equal(beat.slot,1);
      assert.equal(beat.bank[1].tracks[0][1],true);
      assert.equal(stats.snapshot().completed,1);
      assert.ok(t.take().some(frame => frame.ch.join('').includes('Pattern bank')));
      const book = runApp(session, logbook);
      for (const name of ['right','enter','tab','tab','tab','enter']) t.send({name});
      t.send({name:'char',ch:'!'});
      t.send({name:'s',ctrl:true});
      t.send({name:'escape'});
      assert.ok((await book)[0].notes.endsWith('\\n!'));
      assert.ok(t.take().some(frame => frame.ch.join('').includes('SIGNAL LOGBOOK')));
      if ((await import('node:sqlite').catch(()=>null))?.DatabaseSync.prototype.setAuthorizer) {
        let output;
        const browser=runApp(session,sqlite,{download:(name,text)=>{ output=text; }});
        for (const name of ['f4','f5','x','escape','escape'])
          t.send(name==='x' ? {name:'char',ch:'x'} : {name});
        await browser;
        assert.match(output,/avg_price/);
        assert.ok(t.take().some(frame=>frame.ch.join('').includes('After the Rain')));
      }
    } finally { session.close(); }
  `);
  const run = (...args) => execFileSync(process.execPath, args, { cwd:dir, stdio:'inherit', timeout:20000 });
  run('check.mjs');
  copyFileSync(join(root,'test/services/interop-input.test.js'),join(dir,'interop-input.test.js'));
  run('--test','interop-input.test.js');
  run(join(installed,'examples','run.js'), '--check');
  run(join(installed,'examples','run.js'), '--jsx', '--check');
  console.log(`Verified ${files.size} files in ${pkg.filename} with an offline install.`);
  // An app can declare its assets without importing the engine. Run that
  // app before installation, with the engine installed and after removal.
  const audioDir = join(root,'packages','audio');
  for (const name of ['app.js','probe.js'])
    copyFileSync(join(audioDir,'examples','soundcheck',name),join(dir,name));
  writeFileSync(join(dir,'silent.mjs'), `
    import assert from 'node:assert/strict';
    import app, {sounds} from './app.js';
    import {writeFileSync} from 'node:fs';
    import {TerminalSession} from '@lowtolerance/taf/session';
    import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
    import {makeCaps} from '@lowtolerance/taf/term/caps';
    import {runApp} from '@lowtolerance/taf/runtime';
    assert.throws(()=>import.meta.resolve('@lowtolerance/taf-audio'),{code:'ERR_MODULE_NOT_FOUND'});
    writeFileSync('pulse.mod',sounds.probe.module);
    const wire = new MemoryTransport({cols:40,rows:14,caps:makeCaps('ansi')});
    const session = new TerminalSession(wire,{plain:true});
    try {
      const done = runApp(session,app,{plain:true});
      wire.send(Buffer.from('ptq'));
      await done;
      assert.match(Buffer.concat(wire.take()).toString('latin1'),/playing .*Silent/);
    } finally { session.close(); }
  `);
  run('silent.mjs');
  const [audio] = JSON.parse(npm(audioDir,'pack','--json','--pack-destination',dir));
  for (const path of ['LICENSE','bin/taf-audio.js','src/index.js','src/index.d.ts','src/preview.js',
      'src/tracker/load.js','src/tracker/project.js','src/tracker/player.js','src/web/worklet.js','src/web/player.js',
      'examples/soundcheck/app.jsx','examples/soundcheck/app.js','examples/soundcheck/probe.js'])
    assert.ok(audio.files.some(file=>file.path===path),path);
  npm(dir,'install','--no-save',join(dir,pkg.filename),join(dir,audio.filename));
  const audioTest = join(dir,'audio.ts');
  copyFileSync(join(root,'scripts/fixtures/audio.ts'),audioTest);
  const engine = ts.createProgram([audioTest],program.getCompilerOptions()).emit();
  assert.equal(ts.formatDiagnostics(engine.diagnostics,host),'');
  run('audio.js');
  run('node_modules/@lowtolerance/taf-audio/bin/taf-audio.js','info','pulse.mod');
  rmSync(join(dir,'node_modules','@lowtolerance','taf-audio'),{recursive:true});
  run('silent.mjs');
  console.log('Verified optional engine, tracker playback, CLI and silent operation before install and after removal.');
} finally {
  rmSync(dir, { recursive:true, force:true });
}
