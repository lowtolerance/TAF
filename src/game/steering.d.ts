export type SteeringVector = {x:number; y:number};
export interface GridProposal {
  readonly id:number;
  readonly from:SteeringVector;
  /** One cardinal step or stay put. Supply every stationary occupant too. */
  readonly to?:SteeringVector;
  readonly priority?:number;
}
export function resolveGridMoves(proposals:readonly GridProposal[]):
  (SteeringVector & {id:number; moved:boolean})[];
export interface SteeringAgent {
  id:number;
  position:SteeringVector;
  velocity:SteeringVector;
  target?:SteeringVector;
  targetVelocity?:SteeringVector;
  flee?:boolean;
}
/** Returns proposed poses for one simulation tick, in the supplied order. */
export function steerCrowd(agents:readonly SteeringAgent[],options?:{
  speed?:number; acceleration?:number; radius?:number; spacing?:number;
  alignment?:number; cohesion?:number; separation?:number;
  arrival?:number; lookAhead?:number;
}): {id:number; position:SteeringVector; velocity:SteeringVector}[];
