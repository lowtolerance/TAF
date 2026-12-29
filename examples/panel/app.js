import {createElement as h,runView} from '@lowtolerance/taf';

// Each caller gets their own little pedalboard. The meters are settings,
// not live audio. Four-button displays use selection and toggles.
export default function panel(ui) {
  const pedals=['Boost','Echo','Reverb'];
  const levels=[2,4,3];
  const enabled=[false,true,true];
  let page=0;
  return runView(ui,({cols,rows,focused})=>{
    if (rows<8 || cols<21) {
      const label=pedals[page]+(enabled[page]?' ON':' OFF');
      return h('layer',{w:cols,h:rows},
        h('text',{w:cols,h:1,align:'center'},'PEDALBOARD'),
        h('button',{id:'pedal',y:1,w:cols,h:1,autoFocus:true,
          onActivate:()=>{enabled[page]=!enabled[page];}},label));
    }
    const width=Math.min(cols,54), tall=rows>=13;
    const height=tall ? 13 : 8;
    const selected=Math.max(0,pedals.indexOf(focused));
    const title=tall?'TAF   /   PEDALBOARD':'PEDALBOARD';
    const line=(y,fg,text,bg=0)=>h('text',{y,w:width,fg,bg,h:1,align:'center'},text);
    return h('layer',{x:Math.floor((cols-width)/2),y:Math.floor((rows-height)/2),w:width,h:height},
      line(0,0,title,14),
      tall && line(1,8,'SIMULATED CONTROLS'),
      pedals.map((name,i)=>{
        const on=enabled[i];
        const amount=on?levels[i]:0;
        const meter=width>=28 ? '  '+'█'.repeat(amount)+'░'.repeat(5-amount) : '';
        return h('button',{id:name,y:tall?3+i*2:2+i,w:width,h:1,
          fg:on?10:7,focusStyle:{fg:0,bg:14},onActivate:()=>{enabled[i]=!enabled[i];}},
          name.padEnd(7)+(on?' ON':'OFF')+meter);
      }),
      line(height-3,11,pedals[selected]+'  /  '+levels[selected]*20+'%'),
      line(height-1,15,width>=38?'Up/Down move  L/R level  Enter toggle':'Up/Down  OK toggle',4));
  },{pointer:true,initialFocus:pedals[0],onKey({key},ctx) {
    const i=pedals.indexOf(ctx.focused);
    if (key.name==='escape' || key.ch==='q') return ctx.exit();
    if (ctx.focused==='pedal') {
      if (key.name==='up' || key.name==='down') page=(page+(key.name==='down'?1:2))%3;
      return;
    }
    if (i<0) return;
    if (key.name==='down' || key.name==='up')
      ctx.focus(pedals[(i+(key.name==='down'?1:2))%3]);
    if (key.name==='right' || key.name==='left')
      levels[i]=Math.max(0,Math.min(5,levels[i]+(key.name==='right'?1:-1)));
  }});
}
