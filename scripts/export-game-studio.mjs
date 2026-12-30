import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exportGame,step,pocket,link} from './game-page.mjs';
import {createDesk} from '../examples/game-studio/desk.js';
import {layout} from '../examples/game-studio/panel.js';

const out=mkdtempSync(join(tmpdir(),'taf-studio-'));
function guide(html) {
  const desk=createDesk(),pages=[];
  function show(title,caption,next) {
    const id=pages.length,{pane}=layout(desk,80,25);
    pages.push(step(id,title,pane,caption,next?link(next,id+1)+(id?link('Restart',0):''):link('Restart',0)));
  }
  show('Skyglass  /  Scene editor','This guided tour uses captured ANSI 16 frames.','Open the tile palette');
  desk.key('2');desk.key('right');desk.key('x');
  show('Added a shard','The extra shard changes the goal from three to four.','Undo and inspect the ship');
  desk.key('u');desk.key('3');
  show('Ship animation','The blue ship has two frames. Duplicate a frame before painting.','Show collision shapes');
  desk.key('4');
  show('Collision shapes','The ship uses a box. The wing and warden use circles.','Inspect the warden');
  desk.key('5');
  show('Navigation mesh','The warden routes around solid islands.','Run the flight');
  desk.key('1');desk.key('g');
  for (const [tick,label] of [[20,'First shard'],[38,'Through the city'],[53,'Past the warden'],[66,'Gate reached']]) {
    while (desk.state.tick<tick && desk.play) desk.update();
    assert.equal(desk.state.tick,tick);
    show(label,'Tick '+tick+' · '+desk.state.score+'/3 shards',tick<66?'Continue flight':null);
  }
  assert.ok(desk.state.won);
  const bar='<div id="game-tools" role="toolbar" aria-label="Game Studio" hidden>'+
    '<select aria-label="Editor tool"></select>'+
    [['p','Play'],['g','Guide'],['b','Back'],['n','Step'],['f','Replay'],['u','Undo'],['y','Redo'],
      ['v','Compare'],['t','Tier'],['open','Open'],['s','Export']].map(([key,label])=>
      '<button type="button" data-key="'+key+'">'+label+'</button>').join('')+
    '<input type="file" accept=".json,application/json" aria-label="Open scene" hidden></div>';
  const css=`
  #game-tools:not([hidden]){display:flex;flex-wrap:wrap;background:#11152d;gap:4px;padding:6px;border-bottom:1px solid #33415c}
  #game-tools :is(button,select){flex:1;min-width:52px;min-height:36px;font:600 13px system-ui;border:0;border-radius:4px;background:#232d4a;color:#edf3ff;cursor:pointer}
  #game-tools select{min-width:86px;padding:0 5px;background:#334361}
  #game-tools [data-key=p],#game-tools [aria-pressed=true]{background:#75f6da;color:#0d1730}
  #game-tools [data-key=s]{color:#ffda87}
  #game-tools button:disabled{opacity:.48;cursor:default}
  #game-tools button:enabled:hover{box-shadow:inset 0 0 0 2px #75f6da}
  [data-taf=keys].custom [data-taf-key=type]{display:none}
  @media(any-pointer:fine){nav.custom{display:none}}
  @media(any-pointer:coarse){nav.custom{grid-template-columns:repeat(8,minmax(0,1fr));gap:3px;padding:4px}nav.custom button{font-size:13px}}
  @media(max-width:749px){#game-tools:not([hidden]){display:grid;grid-template-columns:minmax(74px,1.55fr) repeat(5,minmax(0,1fr));gap:3px}
  #game-tools :is(button,select){min-height:39px;min-width:0;font-size:12px}}
  @media(max-width:399px){#game-tools :is(button,select){font-size:11px}#game-tools{padding:3px}}
  @media(orientation:landscape) and (max-height:480px){#game-tools:not([hidden]){display:flex;padding:2px;gap:2px}#game-tools :is(button,select){min-height:30px;min-width:0;font-size:11px}nav.custom button{min-height:34px}}
  `;
  return pocket(html,pages,'Skyglass · Guided studio tour','Open the file in a browser with JavaScript for the live editor.')
    .replace('<body>','<body>'+bar).replace('</style>',css+'</style>');
}
await exportGame(out,'game-studio','Game Studio','TAF-Game-Studio.html',guide,true);
const path=join(out,'Skyglass.json');
writeFileSync(path,createDesk().export());
console.log(path);
