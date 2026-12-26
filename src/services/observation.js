// Associate a granted handle with a single diagnostic observer for the
// duration of runApp. A handle shared across observers is ambiguous, so
// suppress its events until it has a single owner again.
const observers = new WeakMap();

export function watchService(handle,report) {
  if (!handle || typeof handle!=='object') return;
  let users = observers.get(handle);
  if (!users) observers.set(handle,users=new Map());
  users.set(report,(users.get(report) ?? 0)+1);
  return ()=>{
    const n = users.get(report);
    if (n>1) users.set(report,n-1);
    else users.delete(report);
    if (!users.size) observers.delete(handle);
  };
}

export function observeService(handle,kind,phase,token) {
  const users = observers.get(handle);
  if (users?.size===1) users.keys().next().value(kind,phase,token);
}
