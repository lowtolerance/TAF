import test from 'node:test';
import assert from 'node:assert/strict';
import {createDialogue} from '@lowtolerance/taf/game/dialogue';

const leave={id:'leave',text:'Another time.',to:'exit'};
const rules={
  offer:{speaker:'Smith',text:'Ready to trade?',choices:[
    {id:'deal',text:'Trade',to:'thanks',when:{coins:{min:5},debt:{max:3},ready:true,ally:'pier'}},
    {id:'ask',text:'What price?',to:'offer'},leave,
  ]},
  exit:{text:'Farewell.'},
  thanks:{text:'Many thanks.'},
};
const facts={coins:5,debt:3,ready:true,ally:'pier'};
const wire=data=>JSON.parse(JSON.stringify(data));

test('dialogue offers only matching branches, in script order, without future node data',()=>{
  const source=wire(rules),d=createDialogue(source),state=d.start('offer');
  source.offer.choices[0].text='Changed!';
  const view=d.view(state,facts);
  assert.deepEqual(view,{speaker:'Smith',text:'Ready to trade?',end:false,choices:[
    {id:'deal',text:'Trade'},{id:'ask',text:'What price?'},{id:'leave',text:'Another time.'},
  ]});
  assert.throws(()=>{view.choices[0].text='Hack';});
  const sold=d.choose(state,'deal',facts);
  assert.equal(sold.node,'thanks');
  assert.deepEqual(d.view(sold),{text:'Many thanks.',end:true,choices:[]});
  assert.throws(()=>d.choose(sold,'leave',facts));
  assert.equal(d.choose(state,'leave').node,'exit');
  assert.equal(state.turn,0);
});

test('dialogue rechecks the facts when a stale menu item arrives',()=>{
  const d=createDialogue(rules),node=d.start('offer');
  assert.equal(d.view(node,facts).choices[0].id,'deal');
  for (const changed of [{},{...facts,debt:4},{...facts,coins:4},{...facts,coins:'6'},
    {...facts,ally:'rivals'},{...facts,ready:1},{...facts,ready:false}]) {
    assert.deepEqual(d.view(node,changed).choices.map(c=>c.id),['ask','leave']);
    assert.throws(()=>d.choose(node,'deal',changed));
  }
  assert.throws(()=>d.choose(node,'unknown',facts));
  assert.equal(node.node,'offer');
});

test('a filtered menu can reopen after a fact change and cycles advance by one turn',()=>{
  const d=createDialogue({...rules,wait:{text:'Waiting',choices:[{...leave,when:{bell:{min:2,max:3}}}]}});
  const wait=d.start('wait');
  assert.deepEqual(d.view(wait,{bell:4}),{text:'Waiting',end:false,choices:[]});
  assert.equal(d.choose(wait,'leave',{bell:2}).node,'exit');
  let node=d.start('offer');
  for (let i=0;i<40;i++) node=d.choose(wire(node),'ask');
  const restored=d.restore(wire(node));
  assert.equal(restored.turn,40);
  assert.equal(d.choose(restored,'deal',facts).turn,41);
  assert.throws(()=>d.choose({...restored,turn:Number.MAX_SAFE_INTEGER},'ask'));
});

test('dialogue rejects dangling edges, duplicate choices, malformed predicates and unsafe text',()=>{
  for (const node of [{text:''},{text:'bad\x1b[2J'},{text:'bad\nline'},{text:'x',choices:null},
    {text:'x',choices:[leave,leave]},{text:'x',choices:[{...leave,to:'missing'}]},
    {text:'x',choices:[{...leave,when:{key:{}}}]},{text:'x',choices:[{...leave,when:{key:{min:3,max:1}}}]},
    {text:'x',choices:[{...leave,when:{key:{test:'yes'}}}]},{text:'x',choices:[{...leave,when:{key:null}}]},
    {text:'x',choices:[{...leave,action:()=>{}}]}]) assert.throws(()=>createDialogue({...rules,x:node}));
  const d=createDialogue(rules),state=d.start('offer');
  assert.throws(()=>d.start('toString'));
  for (const save of [{...state,node:'elsewhere'},{...state,turn:-1},{...state,version:2},{...state,menu:[]}])
    assert.throws(()=>d.restore(save));
  let called=false;
  assert.throws(()=>d.choose(state,'deal',{get ready(){called=true;return true;}}));
  assert.equal(called,false);
  assert.throws(()=>d.view(state,{coins:NaN}));
  assert.throws(()=>d.view(state,{ally:{id:'pier'}}));
});
