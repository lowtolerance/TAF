import {createElement as h, createView, Timeline} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createPulse, createReveal} from '@lowtolerance/taf/ui/effects';
import {composeTransition} from '@lowtolerance/taf/ui/transition';

const view = createView({motion:{maxCompositeCells:80}});
const arrival = createReveal({id:'arrival',targets:['sky'],transition:'slideDown'},view.motion);
const highlight = createPulse({id:'highlight',targets:['status'],base:7,accent:14},view.motion);
const screen = new Screen(80,2);
const frame = new Screen(80,1);
const outgoingFrame = composeTransition(frame,frame,0.5,{transition:'wipeDown'});
view.motion.play(highlight);
view.draw(screen,h(Timeline,{spec:arrival},
  h('surface',{id:'sky',frame,outgoingFrame,continueTransition:true,h:1}),
  h('status',{id:'status',y:1,h:1},'Ready')));
view.motion.dispose();
