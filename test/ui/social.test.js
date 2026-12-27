import test from 'node:test';
import assert from 'node:assert/strict';
import {createView,createElement as h,MessageFeed,PresenceList,NotificationCenter,SpectatorView,
  createMessageFeed,createNotificationCenter} from '@lowtolerance/taf';
import {createHub} from '@lowtolerance/taf/interop';
import {Screen} from '@lowtolerance/taf/term/screen';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import app from '../../examples/social/app.js';
import studio from '../../examples/studio/app.js';

test('bounded channel preserves reading position, tracks unread and resumes live output',async()=>{
  const feed=createMessageFeed({limit:4}),screen=new Screen(30,2),view=createView();
  const add=n=>feed.append({time:'12:01',user:'Lee',text:'Line '+n});
  const draw=()=>{
    view.draw(screen,h(MessageFeed,{id:'feed',feed,w:30,h:2}));
    return screen.ch.join('');
  };
  for(let i=1;i<=4;i++) add(i);
  assert.match(draw(),/Line 3.*Line 4/);
  await view.dispatch({name:'up'}); draw();
  add(5);
  assert.equal(feed.size,4);
  assert.match(draw(),/Line 2.*Line 3/);
  assert.match(renderPlain(view.describe()),/1 unread/);
  add(6); assert.match(draw(),/Line 3.*Line 4/);
  await view.dispatch({name:'end'});
  assert.match(draw(),/Line 5.*Line 6/);
  assert.equal(feed.unread,0);
  feed.clear();
  assert.doesNotMatch(draw(),/Line/);
  feed.append({user:'U',text:'\x1b[2J\u202e'});
  assert.doesNotMatch(draw()+renderPlain(view.describe()),/[\x1b\u202e]/u);
  assert.throws(()=>createMessageFeed({limit:0}));
  view.dispose();
});

test('presence and spectator recheck policy and never paint invite credentials',async()=>{
  let visible=true,watch=true,activations=0;
  const hub=createHub({canSee:()=>visible,canView:()=>watch});
  const topic='demo.game.v1';
  const game=hub.open({user:'Lee',app:'arena',grants:['presence','offer','share'],publish:[topic]});
  const mail=hub.open({user:'Pat',app:'mail',grants:['watch','join','spectate'],subscribe:[topic]});
  const view=createView(),screen=new Screen(45,8);
  try {
    game.enter(()=>true);
    const invite=mail.snapshot()[0].invite;
    assert.ok(invite);
    function draw(tree) {
      view.draw(screen,tree);
      return screen.ch.join('')+renderPlain(view.describe());
    }
    const list=h(PresenceList,{id:'online',source:mail,onActivate:()=>{activations++;}});
    assert.ok(!draw(list).includes(invite));
    visible=false;
    await view.dispatch({name:'enter'});
    assert.equal(activations,0);
    assert.doesNotMatch(draw(list),/Lee/);
    visible=true;
    const offer=new Promise(resolve=>mail.subscribe(topic,resolve));
    const feed=game.shareView(topic,'Watch?');
    feed.update(['Live data']);
    const event=await offer;
    const stream=mail.openView(event.view.token,'pip');
    const panel=h(SpectatorView,{view:stream,w:45,h:8});
    assert.match(draw(panel),/Live data/);
    assert.ok(!draw(panel).includes(event.view.token));
    watch=false;
    const revoked=draw(panel);
    assert.match(revoked,/View unavailable/);
    assert.doesNotMatch(revoked,/Live data/);
    assert.equal(stream.setMode('full'),false);
  } finally {view.dispose();mail.close();game.close();}
  assert.equal(hub.stats().ports,0);
});

test('notices expire before activation and identical replacements cancel old clicks',async()=>{
  let now=1,calls=0;
  const center=createNotificationCenter({limit:1,now:()=>now});
  const notice={user:'Sam',app:'mail',level:'warning',text:'Mail waiting',expiresAt:20};
  const add=()=>center.push(notice,()=>{calls++;});
  const screen=new Screen(38,4),view=createView({pointer:true});
  const draw=()=>view.draw(screen,h(NotificationCenter,{center,id:'alerts',w:38,h:4}));
  add();draw();
  const revision=view.revision;
  const pointer=action=>view.dispatchPointer({kind:'pointer',action,revision,button:0,col:2,row:0,deltaRows:0,
    alt:false,ctrl:false,shift:false});
  await pointer('press'); add();draw();
  assert.notEqual(view.revision,revision);
  await pointer('release');
  assert.equal(calls,0);
  now=20;
  await view.dispatch({name:'enter'});
  assert.equal(calls,0);
  assert.equal(center.size,0);
  assert.equal(add(),undefined);
  now=2;add();draw();
  assert.equal(center.unread,1);
  await view.dispatch({name:'enter'});draw();await view.dispatch({name:'enter'});
  assert.equal(calls,1);
  assert.equal(center.unread,0);
  await view.dispatch({name:'delete'});draw();
  assert.equal(center.size,0);
  assert.doesNotMatch(renderPlain(view.describe()),/Mail waiting/);
  view.dispose();
});

for (const profile of ['ansi','web']) test('Studio messages, alert acceptance, fullscreen and revocation '+profile,async()=>{
  async function show(target,keys) {
    const r=await captureApp(target,{profile,cols:80,rows:25,steps:keys.map(key=>({key})),inspect:true,reducedMotion:true});
    assertCleanCapture(r);assertAccessible(r);
    assert.doesNotMatch(r.text+JSON.stringify(r.semantics),/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-/i);
    return r.text;
  }
  assert.match(await show(studio,Array(7).fill('g')),/Messages and presence/);
  assert.match(await show(app,['2']),/Lee .*demo.game/);
  assert.match(await show(app,['3','enter','a']),/21 points/);
  assert.match(await show(app,['3','enter','f']),/Full view/);
  assert.doesNotMatch(await show(app,['3','enter','f','p','x']),/Public score/);
});
