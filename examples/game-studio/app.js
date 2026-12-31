import {createElement as h,Layer,Surface,Bitmap,Text,runView,presentationTiers} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createDesk} from './desk.js';
import {size} from './art.js';
import {layout} from './panel.js';
import {connectPage} from './page.js';

export const sounds={
  engine:{synth:{wave:'noise',lowpass:410,hold:.045,decay:.04},gain:.24},
  pickup:{synth:{wave:'sine',freq:440,to:1230,slide:.1,hold:.08,decay:.08},gain:.3},
  impact:{synth:{wave:'triangle',freq:144,to:40,slide:.1,hold:.05,decay:.12},gain:.38},
};
export const touchKeys=['left','up','down','right','x','z','c','tab'].map((key,i)=>({
  key,label:['◄','▲','▼','►','X','Z','C','Next'][i],
}));

export function studioApp({project,save}={}) {
  return async function gameStudio(ui) {
    let refresh=()=>{},screen,page;
    function choices() {
      const caps=ui.capabilities;
      return presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    }
    function audition(bus,gain,pan=0) {
      const audio=ui.services.audio;
      if (!gain || !audio?.play || audio.muted || audio.blocked) return false;
      try {return !!audio.play(bus,{gain,pan}).active;} catch {return false;}
    }
    const pageHost=ui.services.page && typeof document==='object' && document.querySelector('#game-tools');
    const desk=createDesk({project,audition,save:pageHost?data=>page.download(data):save});
    if (pageHost) page=connectPage(desk,k=>{desk.key(k,choices());refresh();},()=>refresh());
    try {
      return await runView(ui,ctx=>{
        const {cols,rows,simulation}=ctx;
        refresh=ctx.invalidate;desk.quit=()=>ctx.exit();
        if (desk.play && cols>=40 && rows>=14) simulation.resume();else simulation.pause();
        if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
        const cap=choices();
        if (cap.includes('graphics') && (desk.slot===3 || (desk.compare && cap.length===4))) screen??=createRenderer2D(size);
        desk.stats.present(desk.play,simulation.dropped);
        const {pane,w,h:height,maps,summary,hit}=layout(desk,cols,rows,
          {max:cap,cellPixels:ui.capabilities.cellPixels,reduced:ui.reducedMotion,renderer:screen});
        const left=(cols-w)>>1,top=(rows-height)>>1;
        page?.render(desk.compare && cap.length===4);
        const pointer={
          onPointer(e) {
            if (e.action==='wheel') desk.key(e.deltaRows>0?'tab':'backtab',cap);
            else hit(e.screenCol-left,e.screenRow-top);
          },
          onDrag(e) {
            if (e.action==='end') hit(e.screenCol-left,e.screenRow-top,{
              x:e.screenCol-left+e.startCol-e.col,y:e.screenRow-top+e.startRow-e.row,
            });
          },
        };
        return h(Layer,{w:cols,h:rows},
          h(Surface,{id:'desk',x:left,y:top,w,h:height,frame:pane,describe:()=>summary,...pointer}),
          ...maps.map((v,i)=>h(Bitmap,{...v,x:left+v.x,y:top+v.y,id:'pixel'+i,...pointer,
            describe:()=>'Pixel view of '+desk.project.name+' at tick '+desk.state.tick})));
      },{
        pointer:true,
        actions:{up:['up'],down:['down'],left:['left'],right:['right']},
        onAction({name,phase}) {if (phase!=='release') desk.key(name,choices());},
        onKey({key},ctx) {
          const k=key.ch?.toLowerCase()||key.name;
          if ((k==='q' || k==='escape') && !desk.help) return ctx.exit();
          desk.key(k,choices());
        },
        simulation:{tickRate:12,maxFPS:12,update(dt,tick,actions,ctx){
          desk.update(name=>ctx.actions.held(name));
        }},
      });
    } finally { page?.close(); }
  };
}

export default studioApp();
