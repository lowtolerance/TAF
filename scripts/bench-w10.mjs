// W10 scenario shared by the live 200-session workload and virtual-clock checks.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createElement as h, createView, decodeFrames, Sprite, Timeline} from '@lowtolerance/taf';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createPanels,panelTree} from '@lowtolerance/taf/ui/panels';
import {archive,entry} from './fixtures/tar.mjs';

const appId = 'test.vault';
const sheet = (cols,rows,images) => ({version:1,kind:'sprite',cols,rows,
  frames:images.map((data,i)=>({durationMs:200,fg:i?11:14,data}))});
const runner = decodeFrames(sheet(6,1,[' @>','  @>']));
const fire = decodeFrames(sheet(4,1,[' *  ','  + ']));
const replace = {id:'gate',tracks:[{target:'stone',transition:'dissolve',seed:41,durationMs:800}]};
const heartbeat = {id:'pulse',loop:true,tracks:[{target:'badge',property:'fg',durationMs:900,from:2,to:14}],
  markers:[{name:'hit',atMs:200},{name:'miss',atMs:700}]};
export function pulse(audio) {
  // The second marker deliberately has no approved sample, including on
  // hosts that can play the first one. Missing cues cannot gate progress.
  return {audio,spec:heartbeat,cues:[
    {name:'hit',asset:'click',maxLateMs:400},
    {name:'miss',asset:'absent',maxLateMs:400},
  ]};
}

// Only operator-owned functions are bound. Validate the same data in a
// separate candidate store before changing the live, temporary package index.
export function fixture() {
  const root = mkdtempSync(join(tmpdir(),'taf-w10-'));
  const dispose = () => rmSync(root,{recursive:true,force:true,maxRetries:3});
  const store = name=>createPackageStore(join(root,name),{target:'1.4.0'});
  const live = store('live'), stage = store('stage');
  const bindings = new Map(), catalog = live.catalog(bindings,()=>new Map());
  let release, rollbacks=0, rejected=0;
  function pack(version,wall) {
    const manifest = {schema:1,id:appId,entry:'vault',label:'Vault',version,taf:'^1.4.0'};
    const art = sheet(28,2,[wall.repeat(28)+'\n'+'.'.repeat(28),'.'.repeat(28)+'\n'+wall.repeat(28)]);
    const bytes = archive(entry('app/taf.json',JSON.stringify(manifest)),entry('app/gate.json',JSON.stringify(art)));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const file = join(root,sha256+'.tgz');
    writeFileSync(file,bytes);
    return {version,sha256,file,wall};
  }
  function activate(candidate,rollback=false) {
    const {sha256,file,version,wall} = candidate;
    stage.install(file,{sha256});
    decodeFrames(stage.readFile(appId,sha256,'gate.json'));
    if (rollback) {
      live.rollback(appId,{sha256});
      rollbacks++;
    } else live.install(file,{sha256});
    if (release) assert.throws(()=>catalog.launch(appId,assert.fail),/Refresh/);
    bindings.set(appId,{version,sha256,entry:'vault',app:()=>({
      version,sequence:decodeFrames(live.readFile(appId,sha256,'gate.json')),
    })});
    assert.equal(catalog.discover().length,1);
    release = catalog.launch(appId,app=>app());
    assert.equal(release.sequence.frames[0].ch[0],wall);
  }
  try {
    const first = pack('1.0.0','#'), second = pack('1.1.0','%'), bad = pack('1.2.0','\x1b');
    activate(first);
    return {
      dispose,
      get release() { return release; },
      step(round) {
        if (round%5===2) activate(second);
        if (round%5===3) {
          const current = release;
          assert.throws(()=>activate(bad),/control/);
          assert.equal(current,release);
          assert.equal(catalog.describe(appId).sha256,second.sha256);
          rejected++;
          activate(first,true);
          assert.throws(()=>live.readFile(appId,second.sha256,'gate.json'),/active/);
        }
      },
      stats:()=>({rollbacks,rejected}),
    };
  } catch (error) { dispose(); throw error; }
}

export function scene(i,world) {
  const panels=createPanels([{id:'friends',label:'Friends'}]);
  let current, outgoing, revision=0, version, name;
  function change() {
    const release = world.release;
    version = release.version;
    revision++;
    name = 'F'+i+(revision%2?' away':' here');
    panels.update('friends',{lines:[name]});
    const frames = release.sequence.frames;
    outgoing = current ?? frames[0];
    current = frames[revision%2];
  }
  change();
  return {
    change,
    panel:()=>panelTree(panels.snapshot()[0],{w:12,h:3}),
    draw:()=>h('box',{h:4,title:'Vault '+version},
      h(Timeline,{spec:replace,revision},h('surface',{id:'stone',frame:current,
        outgoingFrame:outgoing,continueTransition:true,decorative:true})),
      h(Sprite,{id:'runner',x:3,y:1,sequence:runner,transparentSpaces:true,decorative:true}),
      h(Sprite,{id:'fire',x:5,y:1,sequence:fire,transparentSpaces:true,decorative:true})),
    check(items) {
      assert.ok(items.some(item=>item.label===name));
      assert.ok(items.some(item=>item.label==='Vault '+world.release.version));
    },
  };
}

// Advance all cadences to the exact same checkpoints, including a draw
// just before replacing the playing dissolve. Compare styled cells and
// public semantic snapshots independently of cue availability.
export function parity(world) {
  function render(fps,mode,sound) {
    let now=0, items, starts=0;
    const audio=sound ? {play(id){
      if (id!=='click') return {active:false};
      starts++;
      return {active:true,stop(){}};
    }} : undefined;
    const view=createView({now:()=>now,motion:{fps,mode},onSemantics:s=>{items=s;}});
    const screen=new Screen(40,14), room=scene(1,world);
    const frames=[], semantic=[];
    function draw() {
      screen.clear();
      view.draw(screen,h('column',null,room.panel(),h(Timeline,pulse(audio),h('text',{id:'badge'},'Draft')),
        room.draw(),h('editor',{id:'edit',grow:1,accessibleLabel:'Editor',defaultValue:'Test'})));
    }
    try {
      for (let frame=0;frame<=fps*1.6;frame++) {
        now=frame*1000/fps;
        draw();
        if (now===400) {
          const before = screen.snapshot();
          room.change();
          draw();
          if (mode==='full') for (const field of ['ch','fg','bg','at'])
            assert.deepEqual(screen[field].slice(4*screen.cols),before[field].slice(4*screen.cols));
        }
        if (now%200===0) {
          room.check(items);
          frames.push(screen.snapshot());
          semantic.push(items);
        }
      }
      assert.equal(frames.length,9);
      const counts = view.motion.inspect().find(item=>item.audio).audio;
      assert.equal(counts.started,starts);
      assert.equal(starts,mode==='full' && sound ? 2 : 0);
      assert.equal(counts.dropped,mode==='full' ? 4-starts : 0);
      if (mode==='full') assert.notDeepEqual(frames[0],frames[1]);
      return {frames,semantic};
    } finally { view.dispose(); }
  }
  const reference=render(20,'full',true);
  for (const fps of [5,20,60]) assert.deepEqual(render(fps,'full',false),reference);
  const still=render(5,'reduced',true);
  assert.deepEqual(render(60,'off',false),still);
  assert.deepEqual(still.semantic,reference.semantic);
  return {fps:[5,20,60],checkpoints:reference.frames.length};
}
