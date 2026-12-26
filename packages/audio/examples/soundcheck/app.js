// Soundcheck: a drive at night, with every part of the engine on a key.
import { createElement as h, runView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { pads, sounds } from './sounds.js';
export { sounds };

const buses = [['music','Music',13],['effects','Effects',11],['ambience','Rain',14]];
const lamps = ['Pick','Echo','Bass','Kick','Snare','Hat','Lead','Pad','Pad','Crash'];

// The road runs on the song's own clock, so posts pass on the beat.
function road(width, height, beat, flash) {
  const screen = new Screen(width,height), middle = width/2, sky = Math.max(2,Math.floor(height*.35));
  for (let i = 0; i < width; i++) {
    const star = (i*7919+31)%97;
    if (star < 7) screen.put(i,(i*13)%sky,star < 2 ? '+' : '.',{fg:star < 2 ? 7 : 8});
    screen.put(i,sky,'_',{fg:flash.snare ? 13 : 5});
  }
  for (let y = sky+1; y < height; y++) {
    const near = (y-sky)/(height-sky), half = 1+near*width*.42;
    const left = Math.round(middle-half), right = Math.round(middle+half);
    screen.put(left,y,'/',{fg:8}); screen.put(Math.min(width-1,right),y,'\\',{fg:8});
    if ((1/near*3+beat*2)%2 < 1) screen.put(Math.round(middle),y,near > .6 ? '█' : '│',{fg:flash.kick ? 15 : 11});
  }
  for (let k = 0; k < 5; k++) {                    // mile markers, one a beat
    const near = 1/(5-k-(beat%1)+.15), y = Math.round(sky+near*(height-sky)*.9), half = near*width*.5;
    if (y >= height || half < 1) continue;
    for (const x of [Math.round(middle-half-2),Math.round(middle+half+2)]) if (x >= 0 && x < width) for (let up = 0; up < Math.ceil(near*4); up++)
      if (y-up > sky) screen.put(x,y-up,up === Math.ceil(near*4)-1 ? '■' : '│',{fg:up === Math.ceil(near*4)-1 ? 9 : 7});
  }
  return screen;
}

export default async function soundcheck(ui) {
  const audio = ui.services?.audio;
  let music, rain, struck = '', until = 0;
  const begin = () => { music = audio?.play('road'); };
  begin();
  function hit(i) {
    const [id,label] = pads[i];
    // Spread the pads from left to right, as they sit on the screen.
    audio?.play(id,{pan:(i%4-1.5)/2});
    struck = label; until = performance.now()+300;
  }
  function weather() { if (rain) { rain.stop(); rain = undefined; } else rain = audio?.play('rain'); }
  function level(name, delta) { audio?.setLevel(name,Math.max(0,Math.min(1,Math.round((audio.level(name)+delta)*10)/10))); }
  function toggle() { if (music?.paused) music.resume(); else music?.pause(); }

  function render(ctx) {
    if (ctx.cols < 50 || ctx.rows < 19) return h('text',null,'Resize to 50x19 or press Esc');
    const w = Math.min(78,ctx.cols), tall = Math.min(24,ctx.rows), inner = w-4, scene = tall-15;
    const elapsed = music?.elapsed ?? 0, at = music?.position ?? {order:0,row:0,hits:[]};
    const has = name => at.hits.some((n,i) => n && lamps[i] === name), sounding = Boolean(music?.active);
    const status = !audio ? 'No audio service' : !audio.supported ? 'Press Sound to listen' : audio.muted ? 'Muted' : music?.paused ? 'Paused' : 'Playing';
    return h('box',{center:true,kind:'double',title:'SOUNDCHECK',w,h:tall,fg:13},
      h('surface',{x:1,y:0,w:inner,h:scene,frame:road(inner,scene,elapsed*132/60,{kick:sounding && has('Kick'),snare:sounding && has('Snare')})}),
      h('text',{x:1,y:scene,w:inner,h:1,fg:15},'Mile Markers'),
      h('text',{x:14,y:scene,w:inner-13,h:1,align:'end',fg:7},status+'  '+String(at.order).padStart(2,'0')+':'+String(at.row).padStart(2,'0')),
      h('row',{x:1,y:scene+1,w:inner,h:1,gap:1},...['Pick','Bass','Kick','Snare','Hat','Lead','Pad','Crash'].map(name =>
        h('text',{w:name.length,h:1,fg:sounding && has(name) ? 14 : 8},name))),
      ...buses.map(([name,label,color],i) => h('row',{x:1,y:scene+3+i,w:inner,h:1,gap:1},
        h('text',{w:8,h:1,fg:color},label),
        h('button',{id:name+'-down',accessibleLabel:label+' down',onActivate:() => level(name,-.1)},'-'),
        h('text',{w:20,h:1,fg:color},'█'.repeat(Math.round((audio?.level(name) ?? 0)*20)).padEnd(20,'░')),
        h('button',{id:name+'-up',accessibleLabel:label+' up',onActivate:() => level(name,.1)},'+'))),
      ...[0,4].map(from => h('row',{key:from,x:1,y:scene+7+(from ? 1 : 0),w:inner,h:1,gap:1},...pads.slice(from,from+4).map(([id,label],i) =>
        h('button',{id,fg:struck === label && performance.now() < until ? 15 : 11,onActivate:() => hit(from+i)},from+i+1+' '+label)))),
      h('row',{x:1,y:scene+10,w:inner,h:1,gap:1},
        h('button',{id:'pause',onActivate:toggle},music?.paused ? 'Resume' : 'Pause'),
        h('button',{id:'rain',fg:rain ? 14 : 7,onActivate:weather},rain ? 'Stop rain' : 'Rain'),
        h('button',{id:'mute',onActivate:() => audio?.mute(!audio.muted)},audio?.muted ? 'Unmute' : 'Mute'),
        h('button',{id:'quit',onActivate:() => ctx.exit()},'Quit')),
      h('text',{x:1,y:scene+12,w:inner,h:1,fg:8},'1-8 Effects  P Pause  R Rain  M Mute  Esc Quit'));
  }
  try {
    return await runView(ui,render,{pointer:true,tickMs:66,onKey({key},ctx) {
      if (key.name === 'escape') return ctx.exit();
      if (key.name !== 'char' || key.ctrl) return;
      const c = key.ch.toLowerCase();
      if (c >= '1' && c <= '8') hit(Number(c)-1);
      else if (c === 'p') toggle();
      else if (c === 'r') weather();
      else if (c === 'm') audio?.mute(!audio.muted);
      else if (c === 'q') ctx.exit();
    }});
  } finally { audio?.stopAll(); }
}
