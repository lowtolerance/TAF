import {createElement as h,Timeline} from './node.js';
import {literal} from './literal.js';
import {frameTrack} from './frames.js';
import {Meter} from './visualizations.js';
import {RichText} from './declarative.js';

function label(text,max=256) {
  if (typeof text!=='string' || !text.trim() || text.length>max) throw TypeError('Invalid game label');
  return literal(text);
}

// Each mounted viewport owns its map's paint buffer. Never advance game time here.
export function GameViewport({id,map,camera={},sprites=[],onPick,accessibleLabel,...box}) {
  const description=label(accessibleLabel);
  const {x=0,y=0}=camera;
  return h('container',box,({cols,rows})=>{
    if (!cols || !rows) return null;
    if (map.frame.cols!==cols || map.frame.rows!==rows) map.resize(cols,rows);
    map.paint({x,y,sprites});
    return h('surface',{id,frame:map.frame,w:cols,h:rows,describe:()=>description,
      pointerEvents:onPick?'auto':'none',
      onPointer:onPick ? e=>e.action==='click' ? onPick({
        x:x+e.col,y:y+e.row,sprite:map.hitTest(e.col,e.row),
      }) : false : undefined});
  });
}

export function GameHUD({stats,h:height=stats.length,...box}) {
  if (!Array.isArray(stats) || !stats.length || stats.length>16) throw RangeError('Expected 1 to 16 stats');
  const lines=stats.map(({name,value,max,fg})=>{
    if (!Number.isFinite(value) || (max!==undefined && (!Number.isFinite(max) || max<=0)))
      throw RangeError('Invalid game stat');
    return {text:label(name,64)+' '+value+(max===undefined?'':'/'+max),value,max,fg};
  });
  return h('container',{...box,h:height},({cols,rows})=>{
    const width=Math.floor(cols/2);
    return h('layer',{w:cols,h:rows},lines.slice(0,rows).map(({text,value,max,fg},y)=>[
      h('text',{y,w:cols,h:1,fg},text),
      max!==undefined && width>=8 && /^[ -~]+$/.test(text) && text.length<width &&
        h(Meter,{x:width,y,w:cols-width,value,max,fg,accessibleLabel:text}),
    ]));
  });
}

export function DialogueBox({speaker,text,fg=14,...box}) {
  const name=label(speaker),line=label(text,8192);
  return h('container',box,({cols,rows},encoding)=>rows && cols ? h('layer',{w:cols,h:rows},
    h('text',{fg,w:cols,h:1},rows===1 ? name+': '+line : name),
    rows>1 && h(RichText,{y:1,w:cols,h:rows-1,encoding},line)) : null);
}

// Timeline owns scheduling, cue dispatch, reduced motion and cleanup.
export function Cutscene({id,sequence,accessibleLabel,revision,loop=false,markers,onMarker,onCue,audio,cues,
  poster=sequence.frames.length-1,...box}) {
  const description=label(accessibleLabel);
  if (!Number.isInteger(poster) || !sequence.frames[poster]) throw RangeError('Invalid poster index');
  const track=frameTrack(id,sequence);
  return h(Timeline,{spec:{id:id+'.playback',tracks:[track],loop,markers},revision,onMarker,onCue,audio,cues},
    h('surface',{w:sequence.cols,h:sequence.rows,...box,id,frame:sequence.frames[poster],
      frames:sequence.frames,pointerEvents:'none',describe:()=>description}));
}
