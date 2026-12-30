// Local, deterministic demonstration. Command-line arguments stand in for
// explicit user actions. The receiving app owns layout and all input.
import {setImmediate as turn} from 'node:timers/promises';
import {createHub} from '@lowtolerance/taf/interop';
import {createPanels} from '@lowtolerance/taf/ui/panels';

const topic = 'arena.spectate.v1';
const hub = createHub({
  canSee:(viewer,subject)=>viewer==='Pat' && subject==='Lee',
  canView:q=>q.topic===topic && q.source.app==='example.arena' && q.viewer.app==='example.mail',
});
const mail = hub.open({user:'Pat',app:'example.mail',grants:['watch','spectate'],subscribe:[topic]});
const arena = hub.open({user:'Lee',app:'example.arena',grants:['presence','share'],publish:[topic]});
const panels = createPanels([
  {id:'mail',label:'Mail',lines:['Unsent reply retained.']},
  {id:'race',label:'Spectator'},
]);

/** @type {{offer?:import('@lowtolerance/taf/interop').ViewOffer, view?:import('@lowtolerance/taf/interop').SpectatorView}} */
const state = {};
function render() {
  const frame=state.view?.read();
  if (frame?.mode==='full') return console.log(frame.lines.join('\n'));
  panels.update('race',{lines:frame?.lines.slice(0,1) ?? ['Broadcast ended']});
  console.log(panels.plain());
}
mail.subscribe(topic,event=>{
  if (event.kind!=='notice' || !event.view) return;
  console.log(event.text, event.view.modes.join(' / '));
  state.offer=event.view;
});

try {
  arena.enter();
  const feed=arena.shareView(topic,'Final lap. Watch Lee?');
  feed.update(['Lee takes the lead','North turn, 2 seconds ahead']);
  await turn();
  for (const choice of process.argv.slice(2)) {
    if (choice!=='pip' && choice!=='full') throw Error('Choose pip or full');
    if (state.view) {
      if (!state.view.setMode(choice)) throw Error('Cannot change presentation');
    } else {
      if (!state.offer) throw Error('No invitation');
      state.view=mail.openView(state.offer.token,choice,render);
      if (!state.view) throw Error('Invitation unavailable');
      render();
      feed.update(['Lee wins','Finish, 1 second ahead']);
    }
    await turn();
  }
  arena.leave();
  await turn();
} finally {
  state.view?.close();
  mail.close();
  arena.close();
}
