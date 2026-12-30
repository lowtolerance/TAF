import { Bitmap, createElement as h, runView } from '@lowtolerance/taf';

const width = 320, height = 200;
const palette = (r,g,b) => Uint16Array.from({length:256},(_,i)=>{
  const wave = phase => Math.round(127.5+127.5*Math.sin(i*Math.PI/128+phase));
  return wave(r)>>3<<11 | wave(g)>>2<<5 | wave(b)>>3;
});
const palettes = [palette(0,2,4),palette(4,5,0),palette(3,3.4,3.8)];

// One reusable buffer per caller. Bitmap reads it during each draw.
function createPlasma() {
  const frame = {width,height,pixels:new Uint16Array(width*height)};
  const wave = new Uint8Array(1024);
  for (let i=0;i<1024;i++) wave[i] = Math.round(63.5+63.5*Math.sin(i*Math.PI/512));
  return (ms,colors) => {
    const t = ms*0.12|0;
    for (let y=0,i=0;y<height;y++) {
      const across = wave[(y*5+t*3)&1023], drift = wave[(y*3-t*2)&1023];
      for (let x=0;x<width;x++)
        frame.pixels[i++] = colors[(wave[(x*4+across*3+t)&1023]+wave[(x*2+y*4-t*2)&1023]+drift+t)&255];
    }
    return frame;
  };
}

/** Space pauses, C changes the colors, H shows the controls over the image. */
export default function plasma(ui) {
  const paint = createPlasma();
  let playing = !ui.reducedMotion, colors = 0, help = false, held = 1500, start = 0;
  return runView(ui,ctx=>{
    const ms = playing ? held+ctx.animationMs-start : held;
    return h('layer',{},
      h(Bitmap,{id:'plasma',frame:paint(ms,palettes[colors]),focusable:true,
        describe:()=>'Drifting color plasma, '+(playing ? 'moving' : 'paused')+
          '. Space pauses, C changes colors, H shows help, Q quits.'}),
      help && h('box',{id:'help',center:true,w:28,h:6,title:'Plasma',bg:0,fg:15},
        h('text',{x:2},'Space  pause\nC      colors\nH      close help\nQ      quit')));
  },{
    tickMs:ui.reducedMotion ? undefined : 40,
    onKey({key},ctx) {
      const ch = key.ch?.toLowerCase();
      if (key.name==='escape' || ch==='q') ctx.exit();
      else if (ch==='h') help = !help;
      else if (ch==='c') colors = (colors+1)%palettes.length;
      else if (ch===' ' && !ui.reducedMotion) {
        if (playing) held += ctx.animationMs-start;
        start = ctx.animationMs;
        playing = !playing;
      }
    },
  });
}
