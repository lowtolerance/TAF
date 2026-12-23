import { createElement as h, runView, themes, Timeline } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createPanels } from '@lowtolerance/taf/ui/panels';
import { createHub } from '../interop/index.js';

// The two scenes are decorative. Room names and commands remain outside the
// moving surface so a caller can act even on the first frame of a transition.
function mural(width, dungeon) {
  const s = new Screen(width, 5);
  s.clear({bg:dungeon ? 0 : 1});
  for (let x = 0; x < width; x++) {
    if (dungeon) {
      const edge = Math.min(x, width-x-1);
      for (let y = 0; y < 5; y++) {
        if (edge < width/3 && (y === 0 || y === 4 || (x+2*y)%6 === 0))
          s.set(x,y,y === 2 ? '▓' : '▒',edge < 4 ? 3 : 8,0);
      }
    } else {
      const height = [1,2,1,3,2,4,1,2,3][Math.floor(x/4)%9];
      if (x%11 === 3) s.set(x,0,'·',15,1);
      for (let y = 5-height; y < 5; y++)
        s.set(x,y,(x+y)%5 ? ' ' : '■',11,0);
    }
  }
  s.center(1, dungeon ? ' DUNGEON CALLER CRAWL ' : ' N I G H T L I N E ', {fg:dungeon ? 11 : 14,bg:0});
  s.center(3, dungeon ? ' FLOOR 03 / THE VAULT ' : ' VIRGINIA BEACH, VA ', {fg:15,bg:0});
  return s.snapshot();
}

const animation = transition => ({id:'crossing',tracks:[
  {target:'skyline',transition,durationMs:300},
]});

function banner(width, joined, revision, motion) {
  const frame = mural(width,joined);
  if (motion.mode !== 'full' || !revision) return h('surface',{frame});
  return h(Timeline,{spec:animation(motion.fps <= 5 ? 'wipe' : 'slide'),revision},
    h('surface',{id:'skyline',frame,outgoingFrame:mural(width,!joined)}));
}

function card(panel, width) {
  const title = (panel.focused ? '> ' : '') + panel.label;
  const lines = panel.collapsed ? ['F  Show friends'] : [
    ...panel.lines, ...panel.actions.map(a => a.key.toUpperCase()+'  '+a.label)
  ];
  return h('box',{title,w:width,h:5,kind:panel.focused ? 'double' : 'single'},
    h('column',{},lines.map((line,i) => h('text',{x:1,fg:i ? 7 : 15},line))));
}

export default async function desktop(ui, {now} = {}) {
  const hub = createHub({now,leaseMs:3600000,canSee:(viewer,subject) => viewer === 'Me' && subject === 'Finch'});
  const dcc = hub.open({user:'Finch',app:'dcc',grants:['presence','offer']});
  const board = hub.open({user:'Me',app:'nightline',grants:['watch','join']});
  const panels = createPanels([
    {id:'activity',label:'Activity',lines:[]},
    {id:'friends',label:'Friends',lines:[],actions:[{id:'simulate',key:'s',label:'Toggle Finch'}]},
  ]);
  let plain = false, reduced = false, joined = false, revision = 0;
  let notice = 'Press S to bring Finch online.';
  let invite, invalidate, seenRevision;
  function refresh() {
    const finch = board.snapshot().find(entry => entry.user === 'Finch');
    seenRevision = board.revision;
    invite = finch?.invite;
    panels.update('friends',{lines:[
      finch ? 'Finch     DCC' : 'Finch     Offline',
      'Kestrel   Away',
    ]});
    panels.update('activity',{
      lines:[joined ? 'Party joined' : finch ? 'Finch in DCC' : 'No invites',
        joined ? 'Floor 03' : 'Main lobby'],
      actions:joined ? [{id:'back',key:'b',label:'Return'}] :
        invite ? [{id:'join',key:'j',label:'Join Finch'}] : [],
    });
    invalidate?.();
  }
  board.watch(() => {
    if (board.revision !== seenRevision) refresh();
  });
  refresh();

  function render(ctx) {
    invalidate = ctx.invalidate;
    const width = Math.min(ctx.cols,76);
    if (width < 40 || ctx.rows < 20)
      return h('text',{},'Resize to 40x20 or Q to quit');
    const commands = [
      'S Simulate  F Friends  Tab Next panel',
      'Enter Action  P '+(plain ? 'Graphics' : 'Plain')+'  Q Quit',
      plain ? 'Motion off' : 'M Motion '+ctx.motion.mode,
    ];
    if (plain) return h('text',{overflow:'clip'},[
      'Nightline / Local demo', notice, '', panels.plain(), '', ...commands,
    ].join('\n'));
    const [activity,friends] = panels.snapshot();
    const left = Math.floor(width/2);
    return h('column',{w:width,h:19,center:true},
      h('row',{h:2},h('text',{fg:14},' ░▒▓ NIGHTLINE'),
        h('text',{grow:1,align:'end',fg:7},'LOCAL DEMO / 1.3 ')),
      banner(width,joined,revision,ctx.motion),
      h('text',{h:1,fg:0,bg:14,align:'center'},notice),
      h('text',{h:1},''),
      h('row',{h:6},card(activity,left),card(friends,width-left)),
      commands.map((line,i) => h('text',{fg:i === 2 ? 8 : 15,align:'center'},line)));
  }

  function onKey({key}, {exit,motion,cols,rows}) {
    const ch = key.ch?.toLowerCase();
    if (key.name === 'escape' || ch === 'q') return exit();
    if (cols < 40 || rows < 20) return;
    if (key.name === 'tab') return panels.next();
    if (ch === 'f') return panels.toggle('friends');
    if (ch === 'p' || ch === 'm') {
      if (ch === 'p') plain = !plain;
      else if (!plain) reduced = !reduced;
      motion.setMode(plain ? 'off' : reduced ? 'reduced' : 'full');
      return;
    }
    const action = key.name === 'enter'
      ? panels.snapshot().find(p => p.focused && !p.collapsed)?.actions[0]?.id
      : {s:'simulate',j:'join',b:'back'}[ch];
    if (action === 'simulate') {
      if (board.snapshot().length) {
        dcc.leave();
        notice = 'Finch signed off.';
      } else {
        if (joined) dcc.enter();
        else dcc.enter(() => true);
        notice = joined ? 'Finch entered DCC.' : 'Finch entered DCC. Press J to join.';
      }
    } else if (action === 'join' && !joined) {
      if (!invite || board.join(invite) !== 'joined') notice = 'No active invitation.';
      else {
        joined = true;
        revision++;
        notice = 'Joined Finch. Press B to return.';
      }
    } else if (action === 'back' && joined) {
      joined = false;
      revision++;
      notice = 'Returned to Nightline.';
    } else return;
    refresh();
  }

  try {
    return await runView(ui,render,{now,theme:themes.ocean,onKey});
  } finally {
    invalidate = undefined;
    board.close();
    dcc.close();
  }
}
