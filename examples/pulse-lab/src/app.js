// Interactive test instrument. One short pulse exercises input routing,
// the framework clock and moving a target with or without pointer reports.
import {createElement as h,runView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

export default function pulseLab(ui) {
  let x=8, y=3, target=[14,3], pulse, menu=false, action='Ready';
  let elapsed=0;
  const clamp=(v,max)=>Math.max(0,Math.min(v,max-1));
  const directions={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};
  return runView(ui,ctx=>{
    const w=ctx.cols, height=ctx.rows-4, plot=new Screen(w,height);
    x=clamp(x,w);
    y=clamp(y,height);
    const age=pulse?Math.min(1500,Math.round(elapsed-pulse.start)):0;
    const ring=pulse && age<1500;
    for (let row=0;row<height;row++) {
      for (let col=0;col<w;col++) {
        const distance=ring && Math.hypot(col-pulse.x,2*(row-pulse.y));
        if (ring && ctx.motion.mode==='full' && Math.abs(distance-age/80)<0.7)
          plot.put(col,row,'*',{fg:11});
        else if (!(row%2 || col%4)) plot.put(col,row,'.',{fg:8});
      }
    }
    plot.put(clamp(target[0],w),clamp(target[1],height),'+',{fg:14});
    plot.put(x,y,'@',{fg:10});
    const status='Probe '+x+','+y+'  '+(pulse?'Ping '+age+'ms':'Idle');
    function aim(col,row) {
      target=[clamp(col,w),clamp(row,height)];
      action='Target '+target.join(',');
    }
    return h('layer',{w,h:ctx.rows},
      h('text',{w,h:1,fg:11},'PULSE LAB  /  '+(menu?'Menu open':'Tracking')),
      h('text',{w,h:1,y:1},status),
      h('surface',{id:'scope',y:2,w,h:height,frame:plot,autoFocus:true,focusable:true,
        describe:()=>status+'. '+action,
        onKeyCapture:e=>{
          if (!menu && ['tab','backtab'].includes(e.key.name)) action='Key '+e.key.name;
        },
        onDrag:e=>{
          if (menu) return;
          if (e.action==='end') aim(e.col,e.row);
          else action='Aiming '+e.col+','+e.row;
        },
        onPointer:e=>{
          if (menu) return;
          if (e.action==='wheel') action='Wheel '+e.deltaRows;
          else aim(e.col,e.row);
        }}),
      h('text',{w,h:1,y:height+2,fg:14},action),
      h('status',{w,h:1,y:height+3},menu?'Esc Return   Q Exit':'Arrows move  Space ping  B aim  Esc menu'));
  },{simulation:{tickRate:20,maxFPS:20,maxSteps:32,update(dt){elapsed+=dt;}},pointer:true,onKey:({key},ctx)=>{
    const k=key.ch?.toLowerCase() ?? key.name;
    if (k==='escape') { menu=!menu;return; }
    if (menu) { if (k==='q') ctx.exit();return; }
    const d=directions[({a:'left',d:'right',w:'up',s:'down'})[k] ?? k];
    if (d && key.shift) {
      target=[clamp(target[0]+d[0],ctx.cols),clamp(target[1]+d[1],ctx.rows-4)];
      action='Target '+target.join(',');
    } else if (d) { x+=d[0];y+=d[1]; }
    else if (k===' ') pulse={start:elapsed,x,y};
    else if (k==='b') { target=[x,y];action='Target '+target.join(','); }
    else action='Key '+(key.ctrl?'Ctrl+':'')+k;
  }});
}
