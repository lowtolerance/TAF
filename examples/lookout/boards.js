// Two installed releases of the board. A caller moves between them at a
// checkpoint, carrying only which check is picked and what is filtered.
import { createElement as h } from '@lowtolerance/taf';
import { draw } from '@lowtolerance/taf/ui/draw';
import { band, bar, c, clock, graph, label, measure, percent, span, theme, tint } from './look.js';
import { incidentList, tell } from './incident.js';
import { updates } from './updates.js';

export const boardReleases = {
  '1.0':{title:'One list, in the order of lookout.json'},
  '1.1':{title:'Problems first, groups, 24-hour uptime and a filter'},
};
const rank = {down:0, warn:1, new:2, up:3};

export function createBoard(release) {
  const next = release === '1.1';
  const listed = (hub, only) => {
    const all = hub.checks;
    if (!next) return all;
    return all.map((s, i) => ({s,i})).filter(({s}) => only !== 'problems' || s.status === 'down' || s.status === 'warn')
      .sort((a, b) => Math.min(rank[a.s.status],2)-Math.min(rank[b.s.status],2) || a.s.check.group.localeCompare(b.s.check.group) || a.i-b.i).map(x => x.s);
  };

  function view(ui, state, list) {
    const {hub} = ui.services, {cols,rows} = ui, wide = cols >= 70, all = hub.checks, now = hub.now();
    const count = status => all.filter(s => s.status === status).length;
    const worst = all.filter(s => s.incident).sort((a, b) => a.incident.started-b.incident.started);
    const picked = list.find(s => s.check.id === state.id) ?? list[0];
    const showDetail = rows >= 18 && picked;
    const alert = hub.problem || (worst.length ? worst[0].check.name + ' has been down for ' + span(now-worst[0].incident.started) +
      (worst[0].incident.ack ? '. ' + worst[0].incident.ack + ' is on it' : '') + (worst.length > 1 ? '. ' + (worst.length-1) + ' more down' : '') : '');

    // Turn the list into lines, then keep the picked one in view.
    const lines = [];
    let group;
    for (const s of list) {
      const heading = next && (s.status === 'down' || s.status === 'warn' ? 'Needs attention' : s.check.group || 'Other');
      if (heading && heading !== group) { lines.push({heading}); group = heading; }
      lines.push({s});
    }
    const space = Math.max(1,rows-3-(alert ? 1 : 0)-(showDetail ? 7 : 0));
    const at = lines.findIndex(l => l.s && l.s === picked);
    const top = Math.max(0,Math.min(at-Math.floor(space/2),lines.length-space));
    const bars = Math.max(6,Math.min(40,cols-(wide ? (next ? 54 : 46) : 34)));
    const line = ({s, heading}) => {
      if (heading) return h('text',{h:1,fg:heading === 'Needs attention' ? c.warn : c.dim},' ' + heading);
      const on = s === picked, bg = on ? c.pick : c.bg;
      return band(bg,
        h('status',{w:2,bg,fg:tint[s.status],align:'end'},s.status === 'down' ? 'X' : s.status === 'warn' ? '!' : '■'),
        h('status',{grow:1,bg,fg:c.text,at:on ? 1 : 0,overflow:'ellipsis'},s.check.name),
        h('status',{w:4,bg,fg:tint[s.status]},label[s.status]),
        h('status',{w:8,bg,fg:c.soft,align:'end'},measure(s)),
        next && wide && h('status',{w:7,bg,fg:c.soft,align:'end'},percent(s.day)),
        h(() => graph(s,bars,bg),{w:bars}), h('status',{w:1,bg},' '));
    };
    const filler = Math.max(0,space-Math.min(space,lines.length-top));
    return h('column',{bg:c.bg,theme},
      band(c.panel, h('status',{fg:c.text,at:1,bg:c.panel},' ' + hub.title),
        h('status',{fg:c.up,bg:c.panel},count('up') + ' up'), h('status',{fg:count('warn') ? c.warn : c.dim,bg:c.panel},count('warn') + ' warn'),
        h('status',{fg:count('down') ? c.down : c.dim,bg:c.panel},count('down') + ' down'),
        h('status',{grow:1,align:'end',fg:c.dim,bg:c.panel},(next && state.only === 'problems' ? 'Problems only  ' : '') + clock(now) + ' ')),
      alert && h('status',{h:1,bg:hub.problem ? c.warn : c.deep,fg:hub.problem ? c.black : c.text,overflow:'ellipsis'},' ' + alert),
      h('text',{h:1},''),
      lines.length ? lines.slice(top,top+space).map(line) : h('text',{h:1,fg:c.up},'  Nothing needs attention.'),
      filler > 0 && h('text',{h:lines.length ? filler : Math.max(0,filler-1)},''),
      showDetail && detail(hub,picked,cols,now),
      bar(cols >= 78 ? '↑↓ Pick  Enter Incident  A Take it  R Check now  ' + (next ? 'P Problems  ' : '') + 'I History  U Updates  Q Quit'
        : '↑↓ Enter A R ' + (next ? 'P ' : '') + 'I U Q   ? Keys'));
  }
  function detail(hub, s, cols, now) {
    const kind = {web:'Web page',port:'Port',cert:'Certificate',disk:'Disk'}[s.check.kind], last = s.incident;
    const line = (name, value, fg = c.text) => h('row',{h:1}, h('text',{w:14,fg:c.dim},name), h('text',{grow:1,fg,overflow:'ellipsis'},value));
    return h('box',{h:7,title:s.check.name,kind:'single'}, h('column',{},
      line(kind,s.check.target), line('Last result',s.detail,tint[s.status]),
      line('Checked',s.at ? span(now-s.at) + ' ago, every ' + span(s.check.every*1000) : 'Not yet'),
      line('Uptime',percent(s.day) + ' today' + (s.long === null ? '' : ', ' + percent(s.long) + ' over 90 days')),
      line('Incident',!last ? 'None open' : 'Open ' + span(now-last.started) + (last.ack ? ', ' + last.ack + ' is on it' : ', nobody has taken it'),last && !last.ack ? c.warn : c.text)));
  }

  return {
    schema:next ? 2 : 1,
    start:() => next ? {id:'',only:'all'} : {id:''},
    save:({id, only}) => next ? {id,only} : {id},
    restore:(data, from) => {
      if (from !== 1 && from !== 2) throw Error('Unknown board state');
      return next ? {id:data.id,only:data.only ?? 'all'} : {id:data.id};
    },
    validate:s => typeof s.id === 'string' && (!next || ['all','problems'].includes(s.only)),
    async step(ui, state, signal) {
      const {hub, name} = ui.services;
      const list = listed(hub,state.only);
      ui.screen.clear({bg:c.bg});
      draw(ui.screen,view(ui,state,list));
      ui.screen.hideCursor();
      ui.flush();
      const seen = hub.revision, second = Math.floor(hub.now()/1000);
      let key = null;
      while (!key && hub.revision === seen && Math.floor(hub.now()/1000) === second) key = await ui.key(150,signal);
      const done = {checkpoint:true};
      if (!key) return done;
      const at = Math.max(0,list.findIndex(s => s.check.id === state.id)), picked = list[at];
      const move = to => { state.id = list[Math.max(0,Math.min(list.length-1,to))]?.check.id ?? ''; };
      const ch = key.name === 'char' ? key.ch.toLowerCase() : '';
      if (key.name === 'up') move(at-1);
      else if (key.name === 'down') move(at+1);
      else if (key.name === 'home') move(0);
      else if (key.name === 'end') move(list.length-1);
      else if (key.name === 'pageup') move(at-10);
      else if (key.name === 'pagedown') move(at+10);
      else if (ch === 'q') return {done:true};
      else if (ch === 'i') await ui.push(incidentList,ui.services);
      else if (ch === 'u') await ui.push(updates,ui.services);
      else if (ch === 'p' && next) state.only = state.only === 'all' ? 'problems' : 'all';
      else if (ch === '?') await tell(ui,'Keys','Enter opens the latest incident.  A takes it.  R checks now.  ' + (next ? 'P shows problems only.  ' : '') + 'I lists past incidents.  U opens updates.  Q quits.');
      else if (picked) {
        if (ch === 'a') {
          if (!picked.incident) await tell(ui,'Nothing to take',picked.check.name + ' has no open incident.');
          else hub.acknowledge(picked.incident.id,name);
        } else if (ch === 'r') hub.checkNow(picked.check.id);
        else if (key.name === 'enter') {
          const last = picked.incident ?? hub.lastIncident(picked.check.id);
          if (last) await ui.push(hub.form,{...ui.services,id:last.id});
          else await tell(ui,'No incidents',picked.check.name + ' has not gone down since Lookout started watching it.');
        }
      }
      return done;
    },
  };
}
