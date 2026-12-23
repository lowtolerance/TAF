import {runView} from "@lowtolerance/taf";

export function childView(ui, title, content, activate) {
  const cue = ui.services.audio?.play('app.open');
  return runView(ui,()=>[title,'',content(),'','B or Esc   Return to Nightline'].join('\n'),{
    motion:{mode:'off'},
    onKey({key},{exit}) {
      if (key.name === 'escape' || key.ch?.toLowerCase()==='b') exit();
      else if (key.name === 'enter') activate();
    },
  }).finally(()=>cue?.stop());
}
