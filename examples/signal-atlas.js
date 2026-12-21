// An ordinary app with a second screen. No dependence on its terminal host.
import { ListState } from '@lowtolerance/taf/ui/list';
import { truncate } from '@lowtolerance/taf/term/width';

const bands = [
  ['019.2','Low tide', 'Ferry bells through the fog.'],
  ['031.7','Polar relay', 'A weather report from last July.'],
  ['046.1','Night freight', 'Six boxcars and a long whistle.'],
  ['063.9','Arcade roof', 'High scores on a broken loop.'],
  ['078.4','Orbit six', 'Two slow pulses. Then silence.'],
  ['092.5','Last diner', 'Coffee, static, the morning news.'],
  ['111.0','Ghost channel', 'You can hear your own receiver.'],
];
const cyan = {fg:14}, gold = {fg:11}, dim = {fg:8};

function small(ui) {
  if (ui.cols >= 40 && ui.rows >= 12) return false;
  ui.screen.clear();
  ui.screen.put(0,0,truncate('Resize to 40x12 or press Q',ui.cols),gold);
  return true;
}

function paintReceiver(s, [rate, title, note], saved, x, y, w) {
  s.box(x,y,w,10,cyan,{kind:'double',title:' RECEIVER '});
  s.center(y+2,rate+'  /  '+title,gold);
  s.center(y+4,note,{fg:15});
  s.center(y+6,'[Enter] '+(saved?'Forget':'Save')+' signal',cyan);
  s.center(y+8,'[Esc] Back',dim);
}

async function listen(ui, paint) {
  const {band, saved} = ui.services;
  for (;;) {
    const s = ui.screen;
    if (!small(ui)) {
      const w = Math.min(54,ui.cols-2), x = Math.floor((ui.cols-w)/2), y = Math.floor((ui.rows-10)/2);
      paint(s, band, saved, x, y, w);
    }
    ui.flush();
    const key = await ui.key();
    if (key.name === 'escape' || key.ch?.toLowerCase() === 'q') return saved;
    if (key.name === 'enter') return !saved;
  }
}

// The JSX example swaps only the receiver's drawing, keeping the same app loop.
export async function atlas(ui, paint = paintReceiver) {
  const list = new ListState(), saved = new Set();
  ui.screen.hideCursor();
  for (;;) {
    const s = ui.screen;
    const h = Math.min(bands.length, Math.max(1,ui.rows-10));
    s.clear();
    if (!small(ui)) {
      const width = Math.min(66,ui.cols-2), x = Math.floor((ui.cols-width)/2);
      const y = Math.floor((ui.rows-h-8)/2);
      s.box(x,y,width,h+8,dim,{kind:'double'});
      s.put(x+3,y+1,'S I G N A L   A T L A S',cyan);
      s.put(x+width-8,y+1,saved.size+' / '+bands.length,gold);
      s.put(x+3,y+2,'─'.repeat(width-6),dim);
      list.clamp(bands.length,h);
      const top = list.top;
      bands.slice(top,top+h).forEach(([rate,title],i) => {
        const index = top+i, active = index === list.sel;
        const style = active ? {bg:6,fg:15} : {fg:7};
        const line = (active?' > ':'   ')+rate+'   '+title;
        s.put(x+2,y+3+i,line.padEnd(width-4),style);
        if (saved.has(index)) s.put(x+width-5,y+3+i,'*',{...style,fg:11});
      });
      const levels = ' ░▒▓█▓▒░';
      for (let i=0; i<width-6; i++) {
        const power = Math.round(4 + 3*Math.sin(i*0.47+list.sel)*Math.cos(i*0.19));
        s.set(x+3+i,y+h+4,levels[power],power>5?11:6);
      }
      s.center(y+h+6,'[↑↓] Tune   [Enter] Listen   [Q] Exit',cyan);
    }
    ui.flush();
    const key = await ui.key();
    if (key.name === 'escape' || key.ch?.toLowerCase() === 'q') return [...saved];
    if (key.name === 'enter' && ui.cols >= 40 && ui.rows >= 12) {
      const index = list.sel;
      const keep = await ui.push(child => listen(child, paint), {band:bands[index], saved:saved.has(index)});
      if (keep) saved.add(index);
      else saved.delete(index);
    } else list.key(key,bands.length,h);
  }
}
