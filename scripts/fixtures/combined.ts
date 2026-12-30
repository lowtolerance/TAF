// Compile against the combined package to catch declaration-only conflicts.
import {createElement as h, createView, Timeline, type KeyInput} from '@lowtolerance/taf';
import type {SpectatorView} from '@lowtolerance/taf/interop';
import {Screen} from '@lowtolerance/taf/term/screen';
import {CommandMenu} from '@lowtolerance/taf/ui/command-menu';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {createReveal} from '@lowtolerance/taf/ui/effects';

export function preview(live: SpectatorView) {
  const commands = createCommands([{
    id:'board.expand',label:'Expand',key:'f',run(){live.setMode('full');},
  }]);
  const key: KeyInput = {name:'char',ch:'f',alt:true};
  const view = createView({motion:{maxCompositeCells:80},
    async onKey(event) { await commands.dispatch(event.key); },
  });
  const spec = createReveal({id:'show',targets:['feed'],transition:'wipeDown'},view.motion);
  const lines = live.read()?.lines ?? [];
  // @ts-expect-error A spectator receives a read-only snapshot.
  const writable: string[] = lines;
  view.draw(new Screen(40,8),[
    h('input',{id:'reply',h:1,textProfile:{encoding:'cp437',width:'grapheme'}}),
    h(CommandMenu,{commands,y:1,h:1}),
    h(Timeline,{spec},h('text',{id:'feed',y:2,h:6},lines.join('\n'))),
  ]);
  return view.dispatch(key);
}
