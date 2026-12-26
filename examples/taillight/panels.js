// Child screens. Each opens over the tracker with ui.push and owns input
// until it closes, while playback continues underneath.
import { createElement as h, createTheme, runView } from '@lowtolerance/taf';
import { hex } from '@lowtolerance/taf/term/screen';
import { KINDS, KNOBS } from './engine.js';
import { EFFECT_HELP, blankPattern } from './song.js';

export const ink = {
  bg:hex('150d15'), beat:hex('1f141f'), bar:hex('2a1a29'), now:hex('5a2130'), text:hex('f3e6df'), soft:hex('b59fae'),
  dim:hex('8a7186'), faint:hex('4a3849'), red:hex('ff4a3b'), lamp:hex('ffd08a'), rose:hex('f08a9b'), cool:hex('8fd3cb'), black:hex('0c070c'),
};
export const theme = createTheme({
  base:{fg:ink.text,bg:ink.bg}, box:{fg:ink.dim,bg:ink.bg}, title:{fg:ink.lamp}, field:{fg:ink.text,bg:ink.bar},
  button:{fg:ink.text,bg:ink.bar}, status:{fg:ink.soft,bg:ink.beat}, progress:{fg:ink.red,bg:ink.bar},
  focus:{fg:ink.black,bg:ink.lamp}, selected:{fg:ink.lamp,bg:ink.beat}, header:{fg:ink.rose}, error:{fg:ink.red},
  disabled:{fg:ink.dim}, placeholder:{fg:ink.dim},
});

const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));

/** A focusable slider built from TAF primitives. Left and Right move it. */
function Knob({id, label, value, text, onStep, w = 14}) {
  const lit = Math.round(clamp(value,0,1)*w);
  return h('row',{id, focusable:true, gap:1, focusStyle:{fg:ink.lamp,bg:ink.bar}, onKey(event) {
    const step = {left:-1,right:1,pagedown:-5,pageup:5}[event.key.name];
    if (!step) return;
    event.preventDefault();
    onStep(step);
  }}, h('text',{w:9,fg:ink.soft},label), h('text',{w,fg:ink.red},'━'.repeat(lit)+'─'.repeat(w-lit)), h('text',{w:6,align:'end',fg:ink.text},text));
}

const sheet = (ctx,title,w,rows,...children) => h('box',{title,center:true,w:Math.min(w,ctx.cols),h:Math.min(rows,ctx.rows),padding:1,kind:'round'},
  h('column',{w:Math.max(0,Math.min(w,ctx.cols)-4),h:Math.max(0,Math.min(rows,ctx.rows)-4)},...children));

const options = extra => ({theme, clear:false, onResize(){}, ...extra});
const keep = (ui,ctx,size) => { if (size.cols !== ctx.cols || size.rows !== ctx.rows) { ui.screen.clear({bg:ink.black}); Object.assign(size,{cols:ctx.cols,rows:ctx.rows}); } };

export function instrumentPanel(state) {
  return ui => {
    const size = {cols:ui.cols,rows:ui.rows};
    const hear = () => state.audio.note(state.inst,state.jam,.85,state.song);
    return runView(ui, ctx => {
      keep(ui,ctx,size);
      const p = state.song.insts[state.inst];
      const change = fn => { state.mark('inst'+state.inst); fn(); state.changed(); };
      const names = p.kind === 'bow' ? {decay:'Sustain',pick:'Attack'} : ['kick','snare','hat'].includes(p.kind) ? {decay:'Length',pick:'(unused)'} : {};
      return sheet(ctx,'Instrument '+(state.inst+1),38,17,
        h('row',{gap:1}, h('text',{w:9,fg:ink.soft},'Name'), h('input',{id:'name',grow:1,value:p.name,maxLength:14,
          onChange:e => change(() => { p.name = e.value; })})),
        h(Knob,{id:'kind',label:'Type',value:KINDS.indexOf(p.kind)/(KINDS.length-1),text:p.kind,
          onStep:d => change(() => { p.kind = KINDS[(KINDS.indexOf(p.kind)+Math.sign(d)+KINDS.length)%KINDS.length]; hear(); })}),
        ...KNOBS.map(([key,label]) => h(Knob,{id:key,label:names[key] ?? label,value:p[key],text:String(Math.round(p[key]*100)),
          onStep:d => change(() => { p[key] = clamp(Math.round(p[key]*50+d)/50,0,1); hear(); })})),
        h('text',{fg:ink.dim},''),
        h('text',{fg:ink.soft,overflow:'clip'},'←→ turn   Space hear'),
        h('text',{fg:ink.soft,overflow:'clip'},'< > instrument   Esc done'));
    }, options({initialFocus:'decay', onKey({key},ctx) {
      if (key.name === 'escape' || key.name === 'f2') ctx.exit();
      if (key.ch === ' ' && ctx.focused !== 'name') hear();
      if (key.ch === '<' || key.ch === '>') { state.inst = (state.inst+(key.ch === '>' ? 1 : 8))%9; hear(); }
    }}));
  };
}

const skies = ['Dusk','Violet','Ember','Teal','Dawn'];
export function songPanel(state) {
  return ui => {
    const size = {cols:ui.cols,rows:ui.rows};
    let selected = state.order;
    return runView(ui, ctx => {
      keep(ui,ctx,size);
      const {song} = state;
      selected = clamp(selected,0,song.order.length-1);
      return sheet(ctx,'Song',46,Math.min(ctx.rows,20),
        h('row',{gap:1}, h('text',{w:9,fg:ink.soft},'Title'), h('input',{id:'title',grow:1,value:song.title,maxLength:40,
          onChange:e => { state.mark('title'); song.title = e.value; state.changed(); }})),
        h(Knob,{id:'bpm',label:'Tempo',value:(song.bpm-40)/200,text:String(song.bpm),
          onStep:d => { state.mark('bpm'); song.bpm = clamp(song.bpm+d,40,240); state.changed(true); }}),
        h('table',{id:'order',grow:1,selected,columns:[{key:'at',label:'#',w:3,align:'end'},{key:'name',label:'Section',grow:1},
          {key:'p',label:'Pattern',w:8,align:'end'},{key:'sky',label:'Sky',w:7}].map(c => ({...c,sortable:false})),
          rows:song.order.map((o,i) => ({at:i+1,name:o.name,p:o.p+1,sky:skies[o.sky]})),
          onChange:e => { selected = e.value; }, onActivate:e => { state.goTo(e.value); ctx.exit(); }}),
        h('text',{fg:ink.soft,overflow:'clip'},'Enter go   +/- pattern   S sky'),
        h('text',{fg:ink.soft,overflow:'clip'},'N new   C clone   R repeat   Del'));
    }, options({initialFocus:'order', async onKey({key},ctx) {
      if (key.name === 'escape' || key.name === 'f3') return ctx.exit();
      if (ctx.focused !== 'order') return;
      const {song} = state, item = song.order[selected], ch = key.ch?.toLowerCase();
      const edit = fn => { state.mark(); fn(); state.changed(true); };
      if (ch === '+' || ch === '=') edit(() => { item.p = (item.p+1)%song.patterns.length; });
      if (ch === '-') edit(() => { item.p = (item.p+song.patterns.length-1)%song.patterns.length; });
      if (ch === 's') edit(() => { item.sky = (item.sky+1)%5; });
      if ('ncr'.includes(ch ?? '-') && song.order.length < 99) {
        if (ch !== 'r' && song.patterns.length >= 64) return;
        edit(() => {
          let {p} = item;
          if (ch === 'n') p = song.patterns.push(blankPattern())-1;
          if (ch === 'c') p = song.patterns.push(structuredClone(song.patterns[item.p]))-1;
          song.order.splice(++selected,0,{...item,p,name:ch === 'n' ? 'New' : item.name});
        });
      }
      if (key.name === 'delete' && song.order.length > 1) edit(() => { song.order.splice(selected,1); });
    }}));
  };
}

const HELP = [
  ['Play',[['Enter','play from here / stop'],['F5','play from the top'],['F6','loop this pattern'],['F4','mute channel']]],
  ['Write',[['Space','edit on / off'],['Z–M  Q–P','two rows of piano keys'],['1','note off'],['Backspace .','clear a cell'],['- =','octave'],['< >','instrument'],
    ['( )','rows to skip after a note'],['Ctrl+Z Ctrl+Y','undo, redo'],['Ctrl+K Ctrl+P','copy, paste channel'],['Ctrl+U Ctrl+D','channel up, down a semitone']]],
  ['Move',[['Arrows Tab','cell, channel'],['PgUp PgDn','one bar'],['[ ]','song section']]],
  ['Screens',[['F2','shape the instrument'],['F3','arrange the song'],['F7','road / fretboard / off'],['Ctrl+S','save'],['Ctrl+E','export WAV']]],
  ['Techniques (letter + 0–F)',Object.entries(EFFECT_HELP)],
];
export function helpPanel() {
  return ui => {
    const size = {cols:ui.cols,rows:ui.rows};
    const items = HELP.flatMap(([title,keys],i) => [...(i ? [''] : []),title,...keys.map(([k,v]) => '  '+k.padEnd(14)+v)]);
    return runView(ui, ctx => {
      keep(ui,ctx,size);
      return sheet(ctx,'Taillight keys',72,30, h('list',{grow:1,items,fg:ink.text,overflow:'auto',focusStyle:{fg:ink.lamp,bg:ink.bar}}),
        h('text',{fg:ink.soft},'↑↓ scroll   Esc close'));
    }, options({onKey({key},{exit}) { if (['escape','f1','enter'].includes(key.name)) exit(); }}));
  };
}
