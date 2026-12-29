// Generated from examples/panel/app.jsx by npm run build:jsx. SHA256 545227da3731d294a3e0f1b336e10bdfd41e0f0aaf8dbb9fb41c5539c48ddd79
import {createElement as h,runView} from '@lowtolerance/taf';

const {heading,status,pedals,readout,help}={
  "heading": {
    "title": "TAF   /   PEDALBOARD",
    "compact": "PEDALBOARD",
    "paused": "PEDALBOARD PAUSED",
    "color": 224
  },
  "status": {
    "simulated": "SIMULATED CONTROLS",
    "a2": "A2   /   48 kHz STEREO",
    "bypass": "TRUE BYPASS   /   LEFT",
    "stereo": "I2S   /   48 kHz STEREO",
    "dry": "DRY BYPASS"
  },
  "pedals": [
    {
      "slot": "boost",
      "label": "Boost",
      "row": 4,
      "level": 2,
      "enabled": false
    },
    {
      "slot": "echo",
      "label": "Echo",
      "row": 6,
      "level": 4,
      "enabled": true
    },
    {
      "slot": "reverb",
      "label": "Reverb",
      "row": 8,
      "level": 3,
      "enabled": true
    }
  ],
  "readout": {
    "row": 11,
    "color": 11,
    "paused": "Select to resume"
  },
  "help": {
    "row": 13,
    "color": 79,
    "text": "Up/Down move  L/R level  Enter toggle",
    "compact": "Up/Down  OK toggle",
    "paused": "Back again resets all pedals"
  }
};
const names=pedals.map(p=>p.label);
const ink=color=>({fg:color&15,bg:color>>4});

// Studio gallery retains Escape-to-exit. The desktop entry mirrors the
// physical pedal with Escape for Back, B for the footswitch and Q to quit.
export default function panel(ui) { return run(ui,'gallery'); }
export function desktop(ui) { return run(ui,'desktop'); }
export function a2Preview(ui) { return run(ui,'a2'); }

function run(ui,mode) {
  let levels,enabled,page,paused;
  function restore() {
    levels=pedals.map(p=>p.level);
    enabled=pedals.map(p=>p.enabled);
    page=0;
    paused=false;
  }
  restore();
  function send(key,i,ctx) {
    const reset=()=>{restore();ctx.focus(names[0]);};
    const move=delta=>{
      page=(i+delta+names.length)%names.length;
      if (ctx.focused!=='pedal') ctx.focus(names[page]);
    };
    if (paused) {
      switch (key) {
    case "enter": paused=false; return;
    case "escape": reset(); return;
    case "bypass": paused=!paused; return;
      }
      return;
    }
    switch (key) {
    case "up": return move(-1);
    case "down": return move(1);
    case "left": levels[i]=Math.max(0,Math.min(5,levels[i]+(-1))); return;
    case "right": levels[i]=Math.max(0,Math.min(5,levels[i]+(1))); return;
    case "enter": enabled[i]=!enabled[i]; return;
    case "escape": paused=true; return;
    case "bypass": paused=!paused; return;
    }
  }
  return runView(ui,ctx=>{
    const {cols,rows,focused}=ctx;
    const capture=event=>{
      if (paused && ['tab','backtab'].includes(event.key.name)) event.preventDefault();
    };
    if (rows<8 || cols<21) {
      const label=names[page]+(enabled[page]?' ON':' OFF');
      return h('layer',{w:cols,h:rows,onKeyCapture:capture},
        h('text',{w:cols,h:1,align:'center'},paused?heading.paused:heading.compact),
        h('button',{id:'pedal',y:1,w:cols,h:1,autoFocus:true,
          onActivate:()=>send('enter',page,ctx)},label));
    }
    const width=Math.min(cols,54),tall=rows>=13,height=tall?13:8;
    const selected=Math.max(0,names.indexOf(focused));
    const line=(y,color,text)=>h('text',{y,w:width,h:1,align:'center',...ink(color)},text);
    const physical=mode==='a2';
    return h('layer',{x:Math.floor((cols-width)/2),y:Math.floor((rows-height)/2),
      w:width,h:height,onKeyCapture:capture},
      line(0,heading.color,paused?heading.paused:tall?heading.title:heading.compact),
      tall && line(1,physical?11:8,physical?(paused?status.bypass:status.a2):status.simulated),
      pedals.map(({label,row},i)=>{
        const on=enabled[i],amount=on?levels[i]:0;
        const meter=width>=28?'  '+'█'.repeat(amount)+'░'.repeat(5-amount):'';
        return h('button',{id:label,y:tall?row-1:2+i,w:width,h:1,fg:on?10:7,
          focusStyle:paused?{fg:on?10:7,bg:0}:ink(224),onActivate:()=>send('enter',i,ctx)},
          label.padEnd(7)+(on?' ON':'OFF')+meter);
      }),
      line(tall?readout.row-1:height-3,readout.color,paused?readout.paused:
        names[selected]+'  /  '+levels[selected]*20+'%'),
      line(tall?help.row-1:height-1,help.color,paused?help.paused:width>=38?help.text:help.compact));
  },{pointer:true,initialFocus:names[0],onKey({key},ctx) {
    if (key.ch==='q'||(mode==='gallery'&&key.name==='escape')) return ctx.exit();
    const i=ctx.focused==='pedal'?page:names.indexOf(ctx.focused);
    if (i>=0) send(key.ch==='b'&&mode!=='gallery'?'bypass':key.name,i,ctx);
  }});
}
