// Shared by the Chrome key lifecycle check and the packed JS consumer.
import {createElement as h,runView} from '@lowtolerance/taf';

export default function actionProbe(ui) {
  let last='ready', presses=0;
  return runView(ui,ctx=>h('text',{},
    [ctx.actions.held('left')?'left':'-',ctx.actions.held('fire')?'fire':'-',last,presses].join(' ')),{
    actions:{left:['left','a'],fire:['space']},
    onAction({name,phase}) {
      last=phase+' '+name;
      if (phase!=='release') presses++;
    },
    onKey({key},ctx) {
      if (key.name==='escape') ctx.exit(presses);
    },
  });
}
