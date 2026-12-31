// The compatibility entry preserves simulation support. The UI entry can
// import the same controller without loading the simulation or its cue clock.
import { viewLoop } from '../game/view-loop.js';
import { runView as runController, run as runLocal } from './view-base.js';
export { createView, createAnimationClock, createDispatchBudget, confirm } from './view-base.js';

export function runView(ui, render, options) {
  return runController(ui, render, options, viewLoop);
}

export function run(render, options) {
  return runLocal(render, options, viewLoop);
}
