import {classicColor,nearest256} from '@lowtolerance/taf/term/caps';
import {measure} from '@lowtolerance/taf/term/measure';
import {blockPair,prepareFrame} from '@lowtolerance/taf';

// Project the logical capture onto the classic palette. Keep the SDK capture
// and its exact wire transcript separate for inspection and regression tests.
export function previewFrame({frame,profile}) {
  if (profile!=='ansi') return prepareFrame(frame);
  const last = frame.ch.length-1;
  const glyphs = new Map();
  const ch = frame.ch.map((c,i)=>{
    if (i===last || !c) return ' ';
    if (c.length===1 && c>=' ' && c<='~') return c;
    if (!glyphs.has(c)) glyphs.set(c,measure(c,{encoding:'cp437',width:'grapheme'})[0].display);
    return glyphs.get(c);
  });
  const fg = frame.fg.map(classicColor), bg = frame.bg.map(c=>c<0 ? c : classicColor(c)&7);
  const at = frame.at.map(a=>a&~1);
  bg[last] = -1;
  at[last] = 0;
  return prepareFrame({...frame,ch,fg,bg,at});
}

// A simulated web frame can be inspected on a classic terminal. Only
// adapt a display copy. The selected profile, original cells, transcript,
// hit coordinates and inspection evidence always refer to the simulation.
const projections=new WeakMap();
export function hostFrame(frame,tier) {
  if (tier>=2) return frame;
  let copies=projections.get(frame);
  if (!copies) projections.set(frame,copies=[]);
  if (copies[tier]) return copies[tier];
  const convert=tier===0 ? classicColor : c=>c<=255 ? c : nearest256(c);
  const fg=frame.fg.map(convert), bg=frame.bg.map(convert);
  let ch=frame.ch;
  if (tier===0) for (let i=0;i<bg.length;i++) {
    if (bg[i]<8) continue;
    if (fg[i]>=0 && !frame.at[i] && (ch[i]==='▀' || ch[i]==='▄')) {
      const pair=ch[i]==='▀' ? blockPair(fg[i],bg[i]) : blockPair(bg[i],fg[i]);
      if (ch===frame.ch) ch=frame.ch.slice();
      ch[i]=pair.ch;
      fg[i]=pair.fg;
      bg[i]=pair.bg;
    } else bg[i]&=7;
  }
  return copies[tier]=prepareFrame({...frame,ch,fg,bg});
}

export const sizes = [[40,14],[80,25],[120,36]];
export const profiles = ['web','ansi','modern'];
export const profileLabel = {web:'Web RGB',ansi:'ANSI16 / CP437',modern:'UTF-8 RGB'};

export function settings(state) {
  const [cols,rows] = sizes[state.size];
  return {cols,rows,profile:profiles[state.profile],steps:state.steps,seed:42,debug:true,reducedMotion:state.reduced};
}

// Keep exact key order when switching clients. Recreate from step zero so
// a self-contained example can be compared with identical synthetic input.
export async function simulate(state,change,signal) {
  const next = {...state,...change};
  if (next.steps.length>256) throw Error('256 steps reached. Press R to restart.');
  if (next.project.preview) {
    const preview=await next.project.preview(settings(next),signal);
    Object.assign(state,change,preview);
    return;
  }
  const report = await next.project.capture({...settings(next),signal});
  const frame = previewFrame(report);
  Object.assign(state,change,{report,frame});
}

// Keep the escape hatch reachable on a keyboard without function keys.
// The command layer can quote either reserved key back to the application.
export const studioKey = key=>key.name==='f8' || (key.ctrl && key.name==='g');

export function inputStep(key) {
  if (key.name==='paste') return {text:key.text};
  if (key.name==='char') return {key:key.ch===' '?'space':key.ch};
  return {key:(key.ctrl?'ctrl-':key.shift?'shift-':'')+key.name};
}

const intervals = [1,10,16,33,50,100,250,500,1000];
export function adjustStep(ms,key) {
  const i=intervals.indexOf(ms);
  return intervals[Math.min(intervals.length-1,Math.max(0,i+(key===']'?1:-1)))];
}

export function describeStep(step) {
  if (!step) return '';
  if (step.advance==='frame') return 'frame';
  if (step.advance) return '+'+step.advance+'ms';
  if (step.key && step.key.length>1) return step.key;
  return step.key?'char':Object.keys(step)[0];
}

// Only commit complete gestures. Bounds checks run again when the script
// is replayed on another profile. Thin long paths without losing endpoints.
export function captureDrag(path,e,frame) {
  const {startCol,startRow,col,row,previousCol,previousRow}=e;
  if (!path) {
    if (previousCol!==startCol || previousRow!==startRow) return;
    path=[[startCol,startRow]];
  }
  if (path[0][0]!==startCol || path[0][1]!==startRow ||
      path.at(-1)[0]!==previousCol || path.at(-1)[1]!==previousRow ||
      col<0 || row<0 || col>=frame.cols || row>=frame.rows) return;
  if (path.length===64) path=path.filter((_,i)=>i===0 || i%2===1);
  path.push([col,row]);
  return path;
}
