// Five fresh hosts per display tier. Only the SQLite file carries the game
// between hosts. The advancing clock is synthetic, all writes are real.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,writeSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {restoreCompetition,sampleGhost} from '@lowtolerance/taf/game/competition';
import {openGameStore} from '@lowtolerance/taf/game/sqlite-store';
import {crossing,guide,openHarbor,scene} from '../examples/tidepost/harbor.js';
import {bitmap,cells,pixels} from '../examples/tidepost/art.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const stages=['build','tide','delivery','mail','reopen'];
const abrupt=23;
const hash=()=>createHash('sha256');

function checkResults({state:s,structures}) {
  assert.equal(s.phase,'done');
  assert.deepEqual(structures.map(p=>[p.id,p.owner,p.x,p.y]),[['west','Nia',7,4]]);
  assert.deepEqual(s.jobs.balances,{Nia:4,Sol:6});
  assert.equal(s.jobs.escrow,0);
  assert.deepEqual(s.jobs.missions.map(m=>[m.owner,m.assignee,m.status,m.reward]),
    [['Nia','Sol','completed',6]]);
  assert.ok(s.turns.finished);
  const scores=restoreCompetition(s.cove).standings();
  assert.deepEqual(scores,restoreCompetition(s.inlet).standings());
  assert.deepEqual(scores.map(p=>[p.rank,p.board,p.player,p.score]),
    [[1,'Cove','Nia',92],[2,'Inlet','Sol',89]]);
  for (const {ghost,score} of scores) {
    assert.equal(ghost.points.length,101-score);
    assert.deepEqual(sampleGhost(ghost,100-score),{x:7,y:4,tick:100-score});
  }
  assert.deepEqual(scene(s,structures[0]).trail,scores[1].ghost.points);
}

function runHost(path,tier,stage) {
  assert.ok(tiers.includes(tier) && stages.includes(stage));
  const time=stage==='build'?0:['tide','delivery'].includes(stage)?crossing:2*crossing;
  const store=openGameStore(path,{namespace:tier});
  const logical=hash(),frames=hash();
  const renderer=tier==='graphics' && createRenderer2D({...pixels,tier});
  let count=0,host;
  function capture() {
    const world=host.read();
    logical.update(JSON.stringify(world)+'\n');
    const map=scene(world.state,world.structures[0]);
    if (renderer) frames.update(bitmap(map,renderer).pixels);
    else {
      const board=cells(map,tier);
      frames.update(board.ch.join('')).update(board.fg).update(board.bg);
    }
    count++;
    return world;
  }
  function report() {
    writeSync(1,JSON.stringify({count,logical:logical.digest('hex'),frames:frames.digest('hex')}));
  }
  function walk(seat) {
    for (let step=0;step<64;step++) {
      const action=guide(capture().state);
      if (action==='use') return seat.read().next;
      assert.ok(['up','down','left','right'].includes(action));
      assert.ok(seat.act(seat.read().next,action));
    }
    assert.fail('Lamp unreachable');
  }
  function advanceOffline(event,phase) {
    const w=capture();
    assert.deepEqual(w.events.filter(e=>e.at<=time).map(e=>e.id),[event]);
    assert.ok(w.players.every(p=>p.until<=time));
    const advanced=host.advance();
    assert.equal(advanced.processed,1);
    assert.equal(advanced.pending,false);
    assert.equal(host.advance().processed,0);
    const next=capture();
    assert.equal(next.state.phase,phase);
    return next;
  }
  try {
    assert.equal(store.load('tidepost')===null,stage==='build');
    host=openHarbor(store,()=>time);
    if (stage==='build') {
      const nia=host.connect('Nia');
      const sequence=walk(nia);
      // Flush only the observations preceding the commit. Exit before
      // disconnect, store.close(), or even reading back the committed lamp.
      report();
      assert.ok(nia.act(sequence,'use'));
      process.exit(abrupt);
    }
    if (stage==='tide') {
      const saved=host.read();
      assert.equal(saved.state.phase,'night');
      assert.equal(saved.players.length,1);
      assert.ok(saved.players[0].until>0);
      const {state:s,structures}=advanceOffline('low-tide','claim');
      assert.equal(structures[0].owner,'Nia');
      assert.equal(s.jobs.escrow,6);
      assert.equal(s.turns.current,'Sol');
      const ghost=restoreCompetition(s.inlet).standings()[0].ghost;
      assert.equal(ghost.points.length,9);
      assert.deepEqual(scene(s,structures[0]).trail,ghost.points);
    } else if (stage==='delivery') {
      const sol=host.connect('Sol');
      const claim=sol.read().next;
      assert.ok(sol.act(claim,'use'));
      assert.equal(sol.act(claim,'use'),false);
      assert.equal(host.read().state.jobs.missions[0].assignee,'Sol');
      const sequence=walk(sol);
      assert.ok(sol.act(sequence,'use'));
      const version=store.load('tidepost').version;
      assert.equal(sol.act(sequence,'use'),false);
      assert.equal(sol.act(sequence+1,'use'),false);
      assert.equal(store.load('tidepost').version,version);
      assert.deepEqual(sol.read().notices,[]);
      const {state:s}=capture();
      assert.equal(s.phase,'mail');
      assert.equal(s.jobs.escrow,0);
      assert.deepEqual(s.jobs.balances,{Nia:4,Sol:6});
      assert.ok(sol.disconnect());
    } else if (stage==='mail') {
      checkResults(advanceOffline('mailboat','done'));
      const nia=host.connect('Nia');
      const {notices}=nia.read();
      assert.equal(notices.length,1);
      const [note]=notices;
      assert.equal(note.from,'Sol');
      assert.equal(note.at,crossing);
      assert.deepEqual(note.data,{text:'Sol lit your beacon',reward:6});
      assert.equal(nia.ack(note.id+1),false);
      assert.ok(nia.ack(note.id));
      assert.equal(nia.ack(note.id),false);
      assert.ok(nia.disconnect());
      capture();
    } else {
      assert.equal(host.advance().processed,0);
      const nia=host.connect('Nia');
      assert.deepEqual(nia.read().notices,[]);
      checkResults(capture());
      assert.ok(nia.disconnect());
    }
    report();
  } finally {
    host?.close();
    store.close();
  }
}

function run() {
  const dir=mkdtempSync(join(tmpdir(),'taf-tidepost-'));
  try {
    const file=join(dir,'harbor.sqlite');
    const frames={};
    let trace,samples;
    for (const tier of tiers) {
      const logical=hash(),rendered=hash();
      let count=0;
      for (const stage of stages) {
        const child=spawnSync(process.execPath,
          ['--no-warnings',fileURLToPath(import.meta.url),'--host',file,tier,stage],
          {encoding:'utf8',windowsHide:true,timeout:30000});
        if (child.error) throw child.error;
        assert.equal(child.status,stage==='build'?abrupt:0,tier+' '+stage+' '+child.stderr);
        const result=JSON.parse(child.stdout);
        logical.update(result.logical);
        rendered.update(result.frames);
        count+=result.count;
      }
      const digest=logical.digest('hex');
      trace??=digest;
      samples??=count;
      assert.equal(digest,trace,'Divergent world in '+tier);
      assert.equal(count,samples);
      frames[tier]=rendered.digest('hex');
    }
    console.log(JSON.stringify({os:process.platform,node:process.version,
      hosts:tiers.length*stages.length,abruptExits:tiers.length,simulatedMs:2*crossing,
      samples,trace,frames}));
  } finally { rmSync(dir,{recursive:true,force:true,maxRetries:3}); }
}

if (process.argv[2]==='--host') runHost(...process.argv.slice(3));
else run();
