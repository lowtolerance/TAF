/** Host-owned synchronous compare-and-swap storage. Version 0 means absent. */
export interface GameStore {
  load(key:string):{readonly version:number;readonly value:unknown}|null;
  commit(key:string,expectedVersion:number,value:unknown):boolean;
}
export function createMemoryGameStore():GameStore;
export interface WorldStructure {
  readonly id:string;
  readonly owner:string;
  readonly at:number;
  readonly x:number;
  readonly y:number;
  readonly data:unknown;
}
export interface WorldNotice {
  readonly id:number;
  /** Null for a world event. */
  readonly from:string|null;
  readonly at:number;
  readonly data:unknown;
}
export interface ScheduledWorldEvent {
  readonly id:string;
  readonly at:number;
  /** Zero for one-shot events, otherwise the recurrence period in ms. */
  readonly every:number;
  readonly data:unknown;
}
export interface WorldResident {
  readonly id:string;
  readonly session:number;
  readonly until:number;
  readonly next:number;
  readonly notices:readonly WorldNotice[];
}
export interface PersistentSnapshot<S> {
  readonly format:1;
  readonly game:string;
  readonly time:number;
  readonly serial:number;
  readonly state:Readonly<S>;
  readonly players:readonly WorldResident[];
  readonly structures:readonly WorldStructure[];
  readonly events:readonly ScheduledWorldEvent[];
}
export interface WorldOperation {
  /** Authenticated principal, or null during a scheduled event. */
  readonly player:string|null;
  readonly event:string|null;
  readonly at:number;
  readonly data:unknown;
  /** Structures at the beginning of this operation. */
  readonly structures:readonly WorldStructure[];
  online(player:string):boolean;
  schedule(id:string,when:number,data:unknown,every?:number):boolean;
  cancel(id:string):boolean;
  build(id:string,x:number,y:number,data:unknown):boolean;
  remove(id:string):boolean;
  encounter(target:string,data:unknown):boolean;
}
export interface PersistentPlayer<I,V> {
  readonly id:string;
  read():{readonly next:number;readonly notices:readonly WorldNotice[];readonly view:Readonly<V>}|null;
  act(sequence:number,data:I):boolean;
  ack(notice:number):boolean;
  renew():boolean;
  disconnect():boolean;
}
export interface PersistentWorld<S,I,V> {
  /** Replaces any previous handle for the same account. Null on backlog or capacity. */
  connect(player:string):PersistentPlayer<I,V>|null;
  /** Host only. Reads the last committed state without advancing time. */
  read():PersistentSnapshot<S>;
  advance():{processed:number;pending:boolean;nextAt:number|null};
  close():void;
}
export function openPersistentWorld<S,I=unknown,V=null>(options:{
  key:string;
  game:string;
  store:GameStore;
  initial:S;
  /** Return undefined to reject an action. Scheduled events must return state. */
  update(state:Readonly<S>,operation:WorldOperation):S|undefined;
  validate?:(state:Readonly<S>)=>boolean;
  /** Defaults to a null view. Never expose the full host record. */
  project?:(state:Readonly<S>,viewer:{player:string;structures:readonly WorldStructure[]})=>V;
  clock?:()=>number;
  leaseMs?:number;
  batch?:number;
}):PersistentWorld<S,I,V>;
