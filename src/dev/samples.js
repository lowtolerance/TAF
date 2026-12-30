// Shared by the simulator, browser gallery and installed API discovery.
export const samples = [
  ['Light Table','light-table',['layers','graphics','subcells','reduced-motion']],
  ['Workbench','workbench',['commands','panels']],
  ['Night Harbor','harbor',['animation','reduced-motion']],
  ['Bitmap Plasma','bitmap',['bitmap','adaptive-rendering']],
  ['Harbor Dispatch','dispatch',['commands','documents','dialogs']],
  ['Harbor Office','harbor-office',['tree-view','data-grid','app-shell']],
  ['Charts and meters','charts',['charts','meters']],
  ['Messages and presence','social',['presence','notifications','spectator']],
  ['Game and cutscene','game',['game','viewport','actions','cutscene']],
  ['Scene workshop','scene3d',['3d','camera','lighting']],
];

// The Lab switches dimensions in place. A core-only or single-solver SDK
// still has a working gallery. Resolve the peers without loading WASM.
try {
  import.meta.resolve('@dimforge/rapier2d-compat');
  import.meta.resolve('@dimforge/rapier3d-compat');
  samples.push(['Physics Lab','physics-lab',['physics','simulation','debugger','replay']]);
} catch (error) {
  if (error.code!=='ERR_MODULE_NOT_FOUND') throw error;
}

samples.push(['Lantern Run','lantern-run',['platformer','2d','levels','replay']]);
samples.push(['Game Studio','game-studio',['game','editor','sprites','tiles','debugger','replay']]);
