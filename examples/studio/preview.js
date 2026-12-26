import {classicColor} from '@lowtolerance/taf/term/caps';
import {measure} from '@lowtolerance/taf/term/measure';
import {prepareFrame} from '@lowtolerance/taf';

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
  if (next.steps.length>32) throw Error('32 steps reached. Press R to restart.');
  const report = await next.project.capture({...settings(next),signal});
  const frame = previewFrame(report);
  Object.assign(state,change,{report,frame,panX:0,panY:0});
}
