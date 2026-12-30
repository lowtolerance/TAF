export interface StatusDefinition {
  readonly id:string;
  /** Number of ticks including the final pulse. */
  readonly duration:number;
  readonly maxStacks?:number;
  /** Health changes per stack per tick. */
  readonly damage?:number;
  readonly healing?:number;
  /** Signed, additive stat changes per stack. */
  readonly modifiers?:Readonly<Record<string,number>>;
}
export interface ActiveStatus extends Required<StatusDefinition> {
  readonly stacks:number;
}
export interface StatusState {
  readonly version:1;
  readonly active:readonly ActiveStatus[];
}
export interface StatusPulses {
  readonly state:StatusState;
  readonly damage:number;
  readonly healing:number;
  /** In expiration order, with ties broken by application order. */
  readonly expired:readonly string[];
}
export function createStatuses():StatusState;
/** Refresh the duration and increment stacks up to maxStacks (default one). */
export function applyStatus(state:StatusState,definition:StatusDefinition):StatusState;
export function clearStatus(state:StatusState,id:string):StatusState;
/** Add all active modifiers to a signed base. The host decides stat limits. */
export function statusValue(state:StatusState,stat:string,base:number):number;
/** Only aggregate across ticks when intermediate health changes need no adjudication. */
export function advanceStatuses(state:StatusState,ticks?:number):StatusPulses;
