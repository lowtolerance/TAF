// Keep the source phase through short compositor stalls. A late 30 Hz
// frame can repay at most two missed intervals, one draw per refresh.
// Long suspensions and an early, overfull queue start a new phase.
export function presentation(time,due,period,depth) {
  const paced=period>=25;
  if(paced && !due && depth===1) due=time+period/2;
  const burst=depth>(paced?3:2);
  if(!burst && time<due-2) return {draw:false,due};
  const late=time-due;
  const rebase=!due || (paced
    ? late>=period*3 || (burst && late<0)
    : burst || Math.abs(late)>=period/2);
  return {draw:true,due:(rebase?time:due)+period};
}
