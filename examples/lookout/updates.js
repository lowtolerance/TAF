// The operator's screen: choose an installed release, review it, apply it or
// go back. Approval is tied to the exact revision that was on screen.
import { createElement as h, runView } from '@lowtolerance/taf';
import { c, clock, span, theme, wrap } from './look.js';
import { tell } from './incident.js';

const plain = error => ({
  'Candidate failed, previous writer recovered':'It could not read the history, so the previous release was reopened. No data was lost.',
  'Stale update review':'Something changed since you looked. Check it and try again.',
}[error.message] ?? error.message);

export async function updates(ui) {
  const {hub, operator} = ui.services;
  let selected = 0, notice = '', bad = false, working = false;

  async function attempt(action, good) {
    working = true;
    try { await action(); notice = good; bad = false; }
    catch (error) { notice = plain(error); bad = true; }
    working = false;
  }
  const review = part => ui.push(child => {
    const seen = part.inspect();
    return runView(child, ({cols, exit}) => {
      const act = (verb, good) => async () => { await attempt(() => part[verb](seen.revision),good); exit(); };
      const who = {resume:seen.active + (seen.active === 1 ? ' open board switches' : ' open boards switch') + ' over in place',
        drain:seen.active ? seen.active + ' writing now, and they finish on the old form first' : 'Nobody is using the form right now',
        process:'It passed a test run in its own process', checkpoint:'Saves a checkpoint first, then reopens and tests the file'}[seen.policy];
      return h('box',{title:'Review: ' + part.title,center:true,w:Math.min(64,cols),h:13,kind:'single',padding:1}, h('column',{},
        h('row',{h:1}, h('text',{w:7,fg:c.dim},'Now'), h('text',{grow:1,overflow:'ellipsis'},seen.current.join(': '))),
        h('row',{h:2}, h('text',{w:7,fg:c.dim},'New'), h('text',{w:Math.min(64,cols)-11,h:2,fg:c.up},wrap(seen.pending.join(': '),Math.min(64,cols)-11))),
        h('text',{h:3,fg:c.soft},wrap(who,Math.min(64,cols)-4)),
        h('row',{h:1,gap:1}, h('button',{id:'apply',onActivate:act('apply',part.title + ' updated')},'Apply'),
          h('button',{id:'discard',onActivate:act('discard','Discarded. Nothing changed')},'Discard'))));
    }, {theme,clear:false,onKey({key},{exit}) { if (key.name === 'escape') { part.discard(seen.revision); exit(); } }});
  });
  const choose = part => ui.push(child => runView(child, ({cols, exit}) => {
    const now = part.inspect(), ids = Object.keys(part.releases), here = now.current[0].slice(8);
    const pick = async id => {
      if (id === here) { notice = 'Release ' + id + ' is already running'; bad = false; return exit(); }
      let staged = false;
      await attempt(async () => { await part.stage(id,part.inspect().revision); staged = true; },'');
      exit(staged);
    };
    return h('box',{title:part.title,center:true,w:Math.min(64,cols),h:ids.length+(now.previous ? 1 : 0)+7,kind:'single',padding:1}, h('column',{},
      h('text',{h:2,fg:c.soft,overflow:'ellipsis'},part.what),
      h('menu',{id:'release',grow:1,overflow:'scroll',items:[...ids.map(id => ({label:(id === here ? '■ ' : '  ') + id + '  ' + part.releases[id].title,action:() => pick(id)})),
        ...(now.previous ? [{label:'< Go back to ' + now.previous[0].toLowerCase(),action:async () => { await attempt(() => part.rollback(part.inspect().revision),part.title + ' went back'); exit(); }}] : [])]})));
  }, {theme,clear:false,onKey({key},{exit}) { if (key.name === 'escape') exit(); }}));

  await runView(ui, ({cols}) => {
    const parts = hub.parts.map(part => ({part,now:part.inspect()}));
    const open = async ({value}) => {
      if (!operator) return tell(ui,'View only','Updates can only be applied from the terminal that runs Lookout.');
      const {part} = parts[value];
      if (part.inspect().fenced) { notice = 'The writer is in an unknown state. Restart Lookout to recover it.'; bad = true; return; }
      if (await choose(part)) await review(part);
    };
    const health = n => n.fenced ? 'Stopped' : {healthy:'Tested',recovered:'Recovered',rejected:'Kept old'}[n.health] ?? 'Running';
    return h('box',{title:'Updates',kind:'single',padding:1}, h('column',{},
      h('table',{id:'parts',h:6,selected,onChange:e => { selected = e.value; },onActivate:open,
        columns:[{label:'Part',w:14},{label:'Release',w:8},{label:'What it does',grow:1},...(cols >= 60 ? [{label:'State',w:10}] : [])].map(x => ({...x,sortable:false})),
        rows:parts.map(({part, now}) => [part.title,now.current[0].slice(8),now.current[1],health(now)])}),
      h('text',{h:2,fg:working ? c.warn : bad ? c.down : c.up},working ? 'Testing the new release...' : wrap(notice,Math.max(10,cols-4))),
      h('text',{h:1,fg:c.dim},'Since this started'),
      h('text',{h:2,fg:c.text,overflow:'ellipsis'},'Running ' + span(hub.now()-hub.started) + '   ' + hub.ran + ' checks   ' + hub.applied + ' updates   ' +
        hub.screens + (hub.screens === 1 ? ' screen' : ' screens') + ', ' + hub.dropped + ' dropped'),
      h('list',{id:'log',grow:1,items:hub.log.map(e => clock(e.at) + '  ' + e.text),overflow:'scroll'}),
      h('text',{h:1,fg:c.dim,overflow:'clip'},'Enter choose a release   Tab log   Esc back')));
  }, {theme,tickMs:500,onKey({key},{exit}) { if (key.name === 'escape') exit(); }});
}
