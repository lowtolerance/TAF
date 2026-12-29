// Advance on the source timeline, not on rounded display refresh times.
// At 30 Hz allow half a frame of initial jitter, even for WebSockets.
// A single pending frame will still display if the producer goes idle.
export function presentation(time,due,period,depth) {
  const paced=period>=25;
  if(paced && !due && depth===1) due=time+period/2;
  const burst=depth>(paced?3:2);
  if(!burst && time<due-2) return {draw:false,due};
  // Catch up one frame per refresh. Rebase after an entire lost period
  // so a long suspension cannot leave a backlog of overdue deadlines.
  const rebase=burst || !due || (paced ? time-due>=period : Math.abs(time-due)>=period/2);
  return {draw:true,due:(rebase?time:due)+period};
}
