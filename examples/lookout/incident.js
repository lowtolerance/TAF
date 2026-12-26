// Incident screens. The form drains: a release change reaches the next person
// to open it, and nobody loses a half-written note.
import { createElement as h, runView } from '@lowtolerance/taf';
import { c, clock, span, theme, wrap } from './look.js';

export const formReleases = {
  '1.0':{title:'Notes and taking an incident'},
  '1.1':{title:'Adds a cause to every incident'},
};
const causes = ['Unknown','Deploy','Network','Hardware','Provider'];
const day = at => new Date(at).toLocaleDateString('en-CA').slice(5) + ' ' + clock(at);

export const tell = (ui, title, text) => ui.push(child => runView(child, ({cols, exit}) =>
  h('box',{title,center:true,w:Math.min(56,cols),h:10,padding:1,kind:'single'}, h('column',{},
    h('text',{h:5,fg:c.text},wrap(text,Math.min(56,cols)-4)), h('button',{id:'ok',w:8,onActivate:() => exit()},'OK'))),
{theme,clear:false,onKey({key},{exit}) { if (key.name === 'escape') exit(); }}));

export function createIncidentForm(release) {
  const next = release === '1.1';
  return {
    schema:1,
    start:() => ({}),
    validate:() => true,
    async step(ui) {
      const {hub, id, name} = ui.services;
      let text = '', cause = Math.max(0,causes.indexOf(hub.incident(id)?.cause)), failed = false;
      const save = exit => { failed = !hub.note(id,name,text,next ? causes[cause] : undefined); if (!failed) exit(); };
      await runView(ui, ({cols, rows, exit}) => {
        const it = hub.incident(id);
        if (!it) return h('text',{fg:c.warn},'This incident could not be read. Press Esc.');
        const notes = hub.notes(id), space = Math.max(1,rows-(next ? 16 : 14));
        return h('box',{title:it.name + (it.ended ? ' was down' : ' is down'),kind:'single',padding:1}, h('column',{},
          h('text',{h:1,fg:it.ended ? c.up : c.down},(it.ended ? 'Lasted ' + span(it.ended-it.started) : 'Down for ' + span(hub.now()-it.started)) + ', from ' + day(it.started)),
          h('text',{h:1,fg:c.soft,overflow:'ellipsis'},it.detail),
          h('text',{h:2,fg:it.ack ? c.text : c.warn},it.ack ? it.ack + ' took this at ' + clock(it.ack_at) : 'Nobody has taken this yet'),
          h('list',{id:'notes',h:space,items:notes.length ? notes.map(n => clock(n.at) + '  ' + n.who + ': ' + n.text) : ['No notes yet'],overflow:'scroll'}),
          next && h('row',{h:2,gap:1}, h('text',{w:6,fg:c.dim},'Cause'), h('tabs',{id:'cause',grow:1,h:1,items:causes,selected:cause,onChange:e => { cause = e.value; }})),
          h('text',{h:1,fg:failed ? c.down : c.dim},failed ? 'The note was not saved. Try again' : 'Add a note'),
          h('editor',{id:'note',h:3,focusStyle:{fg:c.text,bg:c.pick},maxLength:400,value:text,onChange:e => { text = e.value; }}),
          h('text',{h:1},''),
          h('row',{h:1,gap:1}, h('button',{id:'save',onActivate:() => save(exit)},'Save'),
            !it.ack && !it.ended && h('button',{id:'take',onActivate:() => { hub.acknowledge(id,name); }},'Take it'),
            h('button',{id:'close',onActivate:() => exit()},'Close'), h('text',{grow:1,align:'end',fg:c.dim,overflow:'clip'},'Form ' + release))));
      }, {theme,initialFocus:'note',tickMs:1000,onKey({key},{exit}) { if (key.name === 'escape') exit(); if (key.ctrl && key.name === 's') save(exit); }});
      return {done:true};
    },
  };
}

export async function incidentList(ui) {
  const {hub} = ui.services;
  let selected = 0;
  await runView(ui, ({cols, rows, exit}) => {
    const all = hub.incidents();
    return h('box',{title:'Incidents',kind:'single',padding:1}, h('column',{},
      h('table',{id:'incidents',grow:1,selected:Math.min(selected,Math.max(0,all.length-1)),emptyText:'Nothing has gone down yet',
        columns:[{label:'Started',w:11},{label:'Check',grow:1},{label:'Lasted',w:9},...(cols >= 70 ? [{label:'Taken by',w:12},{label:'Cause',w:10}] : [])].map(x => ({...x,sortable:false})),
        rows:all.map(i => [day(i.started),i.name,i.ended ? span(i.ended-i.started) : 'Open',i.ack ?? '-',i.cause || '-']),
        onChange:e => { selected = e.value; }, onActivate:async e => { if (all[e.value]) await ui.push(hub.form,{...ui.services,id:all[e.value].id}); }}),
      h('text',{h:1,fg:c.dim},'Enter opens an incident   Esc goes back')));
  }, {theme,tickMs:1000,onKey({key},{exit}) { if (key.name === 'escape') exit(); }});
}
