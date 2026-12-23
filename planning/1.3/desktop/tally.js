import {childView} from './child.js';

export function tally(ui) {
  const {counter} = ui.services;
  return childView(ui,'Session Tally',
    ()=>'Count   '+counter.read()+'\n\nEnter   Add one',()=>{
      counter.increment();
      ui.services.announce?.('Tally updated to '+counter.read());
    });
}
