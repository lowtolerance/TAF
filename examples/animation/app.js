import { createElement as h, runView, themes, Timeline } from '@lowtolerance/taf';

const spec = {
  id:'presence',
  tracks:[
    {target:'friends', transition:'wipe', durationMs:240},
    {target:'online', property:'x', from:-4, to:0, atMs:120, durationMs:160, easing:'easeOut'},
  ],
};

export default function friends(ui, {now} = {}) {
  let online = true, revision = 0;

  function toggle() {
    online = !online;
    revision++;
  }

  return runView(ui, ({cols, rows, motion}) => {
    if (cols < 36 || rows < 12)
      return h('text', {overflow:'clip'}, 'Resize to 36x12 or Q to quit');
    const width = Math.min(cols, 60);
    const wide = width >= 48;
    const friend = (handle, present, activity, id) =>
      h('row', {h:1},
        h('text', {id, w:wide ? 14 : width-12, fg:present ? 15 : 7}, '  ' + (present ? '■ ' : '· ') + handle),
        h('text', {w:10, fg:present ? 10 : 7}, present ? 'Online' : 'Offline'),
        wide && h('text', {fg:7}, activity));

    return h('column', {center:true, w:width, h:12},
      h('row', {h:2},
        h('text', {fg:14}, ' ░▒▓ NIGHTLINE'),
        h('text', {grow:1, align:'end', fg:15}, (online ? 2 : 1) + ' of 3 online ')),
      h(Timeline, {spec, revision},
        h('box', {id:'friends', title:'Friends', kind:'single', h:7},
          h('column', {y:1},
            friend('Finch', online, online ? 'Reading messages' : 'Just signed off', 'online'),
            friend('Kestrel', true, 'DCC, floor 3'),
            friend('Static', false, 'Last seen yesterday')))),
      // The action stays focused and available even halfway through a wipe.
      h('row', {h:2, justify:'center'},
        h('button', {id:'toggle', h:1, onActivate:toggle}, 'Enter  Toggle Finch')),
      h('text', {align:'center', fg:14}, 'R Replay  M Motion ' + motion.mode + '  Q Quit'));
  }, {
    now, theme:themes.ocean,
    onKey({key}, {motion, exit}) {
      const ch = key.ch?.toLowerCase();
      if (key.name === 'escape' || ch === 'q') return exit();
      if (ch === 'r') revision++;
      if (ch === 'm') motion.setMode({full:'reduced', reduced:'off', off:'full'}[motion.mode]);
    },
  });
}
