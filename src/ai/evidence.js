// One entry per A1 stream running an A5 plan. The deadline signal is unique
// to this turn, even when two plans share a caller or search session. Keep
// live checks out of model messages, public tool descriptors and history.
const turns = new WeakMap();

// A voice turn can offer a local reply after a failed provider call. Never
// signal recovery for a failed memory read, commit, or permission check.
export const providerFailed = Symbol('providerFailed');

export function bindTurn(signal,check,sources) {
  turns.set(signal,{check,sources});
  signal.addEventListener('abort',()=>turns.delete(signal),{once:true});
}

export function retainSource(signal,resolve) {
  turns.get(signal)?.sources.push(resolve);
}

export function turnCheck(signal) {
  return turns.get(signal)?.check;
}
