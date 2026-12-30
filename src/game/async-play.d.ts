/** Persist with the game state. Times are nonnegative integer milliseconds. */
export interface TurnState {
  readonly version:1;
  readonly players:readonly string[];
  readonly turnMs:number;
  /** Monotonic turn token, beginning at one. */
  readonly turn:number;
  readonly now:number;
  readonly current:string|null;
  /** Exclusive deadline. A finished game has no deadline or current player. */
  readonly deadline:number|null;
  readonly finished:boolean;
  readonly winner:string|null;
}
export interface TurnRequest {
  player:string;
  turn:number;
  now:number;
}
export function createTurns(options:{players:readonly string[];now?:number;turnMs:number}):TurnState;
export function advanceTurns(state:TurnState,now:number):TurnState;
/** Only the host may adjudicate a winner. Omit to continue or pass null for a draw. */
export function playTurn(state:TurnState,request:TurnRequest & {winner?:string|null}):TurnState|null;
export function resignTurn(state:TurnState,request:TurnRequest):TurnState|null;

export interface MissionObjective {
  readonly kind:string;
  readonly [key:string]:unknown;
}
export interface GameMission {
  readonly id:number;
  readonly owner:string;
  readonly assignee:string|null;
  readonly objective:MissionObjective;
  readonly created:number;
  readonly expires:number;
  readonly reward:number;
  readonly status:'open'|'claimed'|'completed'|'expired'|'cancelled';
  readonly settledAt:number|null;
}
export interface MissionBoard {
  readonly version:1;
  readonly balances:Readonly<Record<string,number>>;
  /** Initial supply, including money currently in escrow. */
  readonly total:number;
  readonly escrow:number;
  readonly now:number;
  readonly nextId:number;
  readonly missions:readonly GameMission[];
}
export interface MissionRequest {
  player:string;
  id:number;
  now:number;
}
export function createMissionBoard(options:{
  balances:Readonly<Record<string,number>>;now?:number;
}):MissionBoard;
export function advanceMissions(state:MissionBoard,now:number):MissionBoard;
export function postMission(state:MissionBoard,request:{
  player:string;now:number;
  /** Include the observed nextId to reject a duplicate posting. */
  id?:number;
  objective:MissionObjective;reward:number;expires:number;
}):MissionBoard|null;
export function claimMission(state:MissionBoard,request:MissionRequest):MissionBoard|null;
export function cancelMission(state:MissionBoard,request:MissionRequest):MissionBoard|null;
/** A pure host predicate must return true to release the reward. */
export function completeMission(state:MissionBoard,request:MissionRequest,
  verify:(objective:MissionObjective,mission:GameMission)=>boolean
):MissionBoard|null;
