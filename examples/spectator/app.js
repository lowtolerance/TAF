// Two apps, one local host. Only literal public scoreboard lines reach Mail.
// The spectator cannot send race input or inspect the publisher's state.
import {createElement as h,runView,themes} from '@lowtolerance/taf';
import {createHub} from '@lowtolerance/taf/interop';

const topic = 'arena.spectate.v1';
const text = (value,y,fg=7)=>h('text',{x:1,y,h:1,fg,overflow:'clip'},value);
const lane = (runner,n)=>runner+' '+'.'.repeat(n)+'>'+'.'.repeat(18-n);

export default async function spectator(ui) {
  const hub = createHub({
    canSee:(viewer,source)=>viewer==='Pat' && source==='Lee',
    canView:q=>q.source.app==='example.arena' && q.viewer.app==='example.mail' && q.topic===topic,
  });
  const arena = hub.open({user:'Lee',app:'example.arena',grants:['share','presence'],publish:[topic]});
  const mail = hub.open({user:'Pat',app:'example.mail',grants:['watch','spectate'],subscribe:[topic]});
  let offer, feed, view, invalidate, tick = 0;
  let editing = false, draft = '', status = 'Checking the board...';
  const refresh = ()=>invalidate?.();
  mail.subscribe(topic,event=>{
    if (event.kind!=='notice' || !event.view) return;
    offer = event.view;
    status = event.text;
    refresh();
  });
  function publish() {
    const lap = Math.floor(tick/19)+1;
    feed.update(['Lap '+lap+'   /   East circuit',
      lane('Lee',tick%19),lane('Sam',Math.floor(tick*0.94)%19),
      'Split '+(tick-Math.floor(tick*0.94))+' ticks']);
  }
  function dismiss() {
    view?.close();
    offer = view = undefined;
    status = 'Spectator closed. R for a new invite.';
  }
  function invite() {
    dismiss();
    arena.enter();
    feed = arena.shareView(topic,'Lee is racing. Watch the circuit?',{ttlMs:60000});
    publish();
  }
  function render(ctx) {
    invalidate = ctx.invalidate;
    const w = Math.min(ctx.cols,72);
    if (w<40 || ctx.rows<16) return text('Resize to 40x16 or Esc',0);
    const frame = view?.read();
    if (view && !frame) dismiss();
    if (frame?.mode==='full') return h('box',{center:true,w,h:12,title:'Circuit / Full view',kind:'double'},
      ...frame.lines.map((line,i)=>text(line,i*2+1,i===1?14:15)),text('P Picture in picture   Esc Back',9,11));
    const pip = frame && h('box',{x:w-31,y:5,w:29,h:5,title:'Race / PiP',fillInside:true},
      ...frame.lines.slice(0,3).map((line,i)=>text(line,i,i===1?14:7)));
    return h('box',{center:true,w,h:16,title:'Local mail',kind:'double'},
      text('To Lee   /   Weekend plans',0,11),
      text(editing?'Reply   [editing]':'Reply   [held]',2),
      editing ? h('input',{x:1,y:3,h:1,w:w-4,id:'reply',accessibleLabel:'Reply',value:draft,
        maxLength:120,onChange:e=>{draft=e.value;},onActivate:()=>{editing=false;}}) :
        text(draft || '(empty)',3,15),
      pip,
      h('status',{x:1,y:10,h:1},status),
      text(editing?'Enter or Esc holds your draft':'P PiP   F Full   E Edit   R Invite',12,11),
      text(editing?'Letters stay in your reply':'Esc Close view   Q Quit',13));
  }
  function onKey({key},ctx) {
    const ch = key.ch?.toLowerCase();
    if (ctx.cols<40 || ctx.rows<16) {
      if (key.name==='escape') ctx.exit();
      return;
    }
    if (editing) {
      if (key.name==='escape') editing=false;
      return;
    }
    if (key.name==='escape') {
      if (view) dismiss();
      else ctx.exit();
    } else if (ch==='q') ctx.exit();
    else if (ch==='r') invite();
    else if (ch==='e' && view?.read()?.mode!=='full') editing=true;
    else if (ch==='p' || ch==='f') {
      const mode = ch==='p'?'pip':'full';
      if (view) {
        if (!view.setMode(mode)) status='Presentation unavailable.';
      } else if (offer) {
        view=mail.openView(offer.token,mode,refresh);
        offer=undefined;
        status=view?'Watching Lee. F expands the race.':'Invite expired. R for another.';
      }
    }
  }
  invite();
  const timer = setInterval(()=>{
    if (arena.renew()) { tick++; publish(); }
    else { hub.sweep(); refresh(); }
  },500);
  try { return await runView(ui,render,{theme:themes.ocean,onKey}); }
  finally {
    clearInterval(timer);
    invalidate=undefined;
    dismiss();
    mail.close();
    arena.close();
  }
}
