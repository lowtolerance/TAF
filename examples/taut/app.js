// TAUT. A guitar made of rigid bodies, stepped once per audio sample.
import {Bitmap,createElement as h,createSurface,runView} from '@lowtolerance/taf';
import {rgb} from '@lowtolerance/taf/term/screen';
import {createBakery} from './bakery.js';
import {createEngine,strings} from './engine.js';
import {createPainter,layout} from './paint.js';

export const touchKeys=[
  {key:'space',label:'Time'},{key:'p',label:'Tune'},{key:'c',label:'Clear'},{key:'h',label:'Help'},
  {key:'m',label:'Marble'},{key:'w',label:'Weight'},{key:'b',label:'Bar'},{key:'r',label:'Room'},
];
export const multiTouch=true;
export const playThroughSilent=true; // An instrument that stays quiet looks broken.

const ink=rgb(255,238,205), dim=rgb(196,150,104), hot=rgb(255,196,92), wood=rgb(43,20,13);
const tools={m:'marble',w:'weight',b:'bar'};
const asks={marble:'Tap a string to set a marble on it',weight:'Tap a string to hang lead from it',bar:'Tap a string to slide steel under it'};
const help=[
  'Each string is a row of rigid','bodies. One physics step makes one','audio sample. No oscillators.','',
  'Tap or drag   Pluck',
  'Space         Swoop time up or down',
  'Left / Right  Nudge the time lever',
  'P             Tune on or off',
  'M  W  B       Marble, weight, bar',
  '1 to 6        Pluck a string',
  'C             Clear the strings',
  'R             Room echo on or off',
  'H  Q          Close help, quit','',
  'Slow it down to see the sound.',
];

export default async function taut(ui) {
  const bakery=await createBakery(), engine=createEngine(bakery), painter=createPainter();
  const stream=ui.services.audio?.stream?.({channel:'music'});
  let tool, showHelp=false, met=false, lastPaint=performance.now(), last=performance.now(), lead=0, view, sliding=false, cols=0, rows=0;
  const fingers=new Map();
  engine.begin();

  // Bitmap treats a cell as 1 by 2, so keep that shape and fill the area.
  const size=(c,r)=>{
    const wide=c*(ui.capabilities?.cellPixels?.width ?? 4), w=Math.min(wide,Math.sqrt(400000*c/(r*2)));
    return [Math.max(80,Math.round(w)),Math.max(48,Math.round(w*r*2/c))];
  };
  const area=()=>({top:1,rows:rows-4});
  function locate(col,row) {
    const {top,rows:tall}=area(), plan=layout(1000,1000), y=(row+0.5-top)/tall*1000;
    let string=0;
    for(let i=1;i<6;i++) if(Math.abs(plan.rows[i]-y)<Math.abs(plan.rows[string]-y)) string=i;
    return {string,y,plan,at:((col+0.5)/cols*1000-plan.nut)/plan.length};
  }
  function swoop() {
    const up=engine.swoop();
    if(up && !met) { met=true; engine.play(true); }
  }
  const slide=col=>{ engine.lever01((col-8)/(cols-16)); met=true; };
  function press(col,row) {
    if(showHelp) { showHelp=false; return; }
    if(row>=rows-3) { sliding=true; if(col>=8 && col<cols-7) slide(col); else swoop(); return; }
    const {string,at}=locate(col,row), where=Math.max(0.04,Math.min(0.96,at));
    if(tool) { engine.place(string,tool,Math.round(where*40)/40); tool=undefined; }
    else engine.pluck(string,where);
  }
  function drag(from,to) {
    if(sliding) { slide(to.col); return; }
    if(to.row>=rows-3 || from.row>=rows-3) return;
    const a=locate(from.col,from.row), b=locate(to.col,to.row);
    const crossed=a.plan.rows.map((y,i)=>[y,i]).filter(([y])=>(a.y-y)*(b.y-y)<0);
    if(b.y<a.y) crossed.reverse();
    for(const [,i] of crossed) engine.pluck(i,Math.max(0.04,Math.min(0.96,b.at)),0.85);
  }
  const off=ui.services.touch?.subscribe(({id,phase,col,row})=>{
    const before=fingers.get(id);
    if(phase==='down') { fingers.set(id,{col,row}); press(col,row); }
    else if(phase==='move' && before) { fingers.set(id,{col,row}); drag(before,{col,row}); }
    else { fingers.delete(id); if(!fingers.size) sliding=false; }
    view?.invalidate();
  });

  // A mouse arrives through the surfaces, in their own cells.
  function mouse(e,top) {
    if(e.action==='wheel') { engine.lever01(engine.lever-e.deltaRows*0.05); return true; }
    press(e.col,e.row+top); sliding=false;
  }
  function mouseDrag(e,top,lever=false) {
    if(lever) slide(e.col);
    else if(!showHelp) drag({col:e.previousCol,row:e.previousRow+top},{col:e.col,row:e.row+top});
  }

  const timer=setInterval(()=>{
    const now=performance.now(), ms=Math.min(120,now-last);
    last=now;
    bakery.idle();
    let block=ms;
    if(stream?.active && !lead) { lead=35; block+=lead; }       // Start a little ahead of the speaker.
    if(!stream?.active) lead=0;
    stream?.push(engine.advance(block),44100);
  },10);

  const speed=()=>{ const n=1/engine.rate; return n<1.02 ? 'full speed' : 'slowed '+(n<10 ? n.toFixed(1) : Math.round(n))+' times'; };
  function hint() {
    if(tool) return asks[tool];
    if(!met) return stream ? 'Press Time to hear what you are seeing' : 'Press Space to bring it up to speed';
    const steps=(bakery.steps/1e6).toFixed(2)+'M physics steps';
    return bakery.pending ? 'Working out '+bakery.pending+(bakery.pending===1?' note':' notes') : steps+' so far';
  }
  const spoken=()=>'TAUT, a guitar made of rigid bodies. Time '+speed()+'. Tune '+(engine.playing?'playing':'stopped')+'. '+
    strings.map((s,i)=>engine.prep[i] ? s.name+' has a '+engine.prep[i].kind : '').filter(Boolean).join('. ')+
    ' Keys 1 to 6 pluck. Space changes time. H shows help.';

  try {
    return await runView(ui,ctx=>{
      view=ctx; ({cols,rows}=ctx);
      const now=performance.now(), gap=Math.min(50,now-lastPaint); lastPaint=now;
      const {top,rows:tall}=area(), [w,hh]=size(cols,tall);
      const hud=createSurface(cols,rows), w0=cols-16;
      hud.fill(0,0,cols,rows,' ',{fg:ink,bg:wood});
      hud.put(1,0,'TAUT',{fg:hot,bg:wood});
      hud.put(6,0,(speed()+(engine.playing?'  tune':'')+(engine.room?'  room':'')).slice(0,cols-7).padStart(cols-7),{fg:dim,bg:wood});
      hud.put(1,rows-3,hint().slice(0,cols-2),{fg:tool||!met?hot:ink,bg:wood});
      hud.put(1,rows-2,'motion',{fg:dim,bg:wood}); hud.put(cols-6,rows-2,'sound',{fg:dim,bg:wood});
      const x=Math.round(engine.lever*(w0-1));
      hud.put(8,rows-2,'━'.repeat(x),{fg:hot,bg:wood}); hud.put(8+x,rows-2,'█',{fg:ink,bg:wood}); hud.put(9+x,rows-2,'─'.repeat(w0-1-x),{fg:dim,bg:wood});
      return h('layer',{},
        h('surface',{id:'time',x:0,y:0,w:cols,h:rows,frame:hud,
          onPointer:e=>e.row<rows-3 ? undefined : mouse(e,0),onDrag:e=>mouseDrag(e,0,true),describe:()=>'Time lever. '+speed()}),
        h(Bitmap,{id:'guitar',x:0,y:top,w:cols,h:tall,zIndex:1,frame:painter.draw(engine,w,hh,Math.max(16,gap)),describe:spoken,
          onPointer:e=>mouse(e,top),onDrag:e=>mouseDrag(e,top)}),
        showHelp && h('box',{id:'help',center:true,zIndex:2,w:Math.min(cols,44),h:Math.min(rows,help.length+2),title:'Taut',bg:wood,fg:ink},
          h('text',{x:1,fg:ink,bg:wood},help.join('\n'))));
    },{
      tickMs:ui.reducedMotion ? 50 : 16,
      pointer:true,
      onKey({key},ctx) {
        const ch=key.ch?.toLowerCase();
        if(key.name==='escape' || ch==='q') { if(showHelp) showHelp=false; else if(!ui.services.page) ctx.exit(); }
        else if(ch===' ') swoop();
        else if(key.name==='left' || key.name==='right') { met=true; engine.lever01(engine.lever+(key.name==='left'?-0.06:0.06)); }
        else if(ch==='p') { met=true; engine.play(); if(engine.playing && engine.aim<0.3) engine.swoop(); }
        else if(ch==='c') engine.clear();
        else if(ch==='r') engine.toggleRoom();
        else if(ch==='h') showHelp=!showHelp;
        else if(tools[ch]) tool=tool===tools[ch] ? undefined : tools[ch];
        else if(ch>='1' && ch<='6') {
          const i=+ch-1;
          if(tool) { engine.place(i,tool,0.6); tool=undefined; } else engine.pluck(i,0.14);
        }
      },
    });
  } finally { clearInterval(timer); off?.(); stream?.stop(); bakery.close(); }
}
