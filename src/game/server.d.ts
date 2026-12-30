import type {GameEntity,GameSnapshot,GamePacket} from './replication.js';

export type GameCommand<I> = {
  readonly player:number; readonly sequence:number; readonly seen:number; readonly data:I;
};
export type GameTurn<I> = {
  readonly players:readonly number[];
  readonly commands:readonly GameCommand<I>[];
};
export type GameUpdate<E extends GameEntity,M,I> = (
  previous:GameSnapshot<E,M>,
  turn:GameTurn<I> & {readonly tick:number; at(tick:number):GameSnapshot<E,M>|null}
)=>{entities:readonly E[];meta:M};
export type GameRecording<E extends GameEntity,M,I> = {
  readonly game:string; readonly version:1; readonly initial:GameSnapshot<E,M>;
  readonly historyTicks:number; readonly perTick:number; readonly frames:readonly GameTurn<I>[];
};
export type GameViewer = { readonly id:number; readonly spectator:boolean };
export interface GameConnection<E extends GameEntity,M,I> extends GameViewer {
  readonly active:boolean;
  /** Expected next input and last committed sequence. */
  readonly next:number;
  readonly processed:number;
  input(sequence:number,value:I,seen?:number):boolean;
  read():GamePacket<E,M>|null;
  ack(revision:number):boolean;
  resync():void;
  disconnect():boolean;
  leave():boolean;
}
export interface GameServer<E extends GameEntity,M,I,V=M> {
  readonly state:GameSnapshot<E,M>;
  readonly players:number;
  readonly spectators:number;
  readonly recording:boolean;
  join(identity:string, options?:{spectator?:boolean}):GameConnection<E,V,I>|null;
  resume(identity:string):GameConnection<E,V,I>|null;
  step():GameSnapshot<E,M>;
  at(tick:number):GameSnapshot<E,M>|null;
  recordingData():GameRecording<E,M,I>|null;
  close():void;
}
export function createGameServer<E extends GameEntity,M,I=unknown,V=M>(options:{
  game:string;
  initial:{entities:readonly E[];meta:M};
  update:GameUpdate<E,M,I>;
  validate?:(value:unknown)=>boolean;
  capacity?:number; spectators?:number; historyTicks?:number;
  spectatorDelay?:number; reconnectTicks?:number; perTick?:number; recordBytes?:number;
  include?:(viewer:GameViewer,entity:E,state:GameSnapshot<E,M>)=>boolean;
  describe?:(viewer:GameViewer,state:GameSnapshot<E,M>)=>V;
}):GameServer<E,M,I,V>;
export function replayGame<E extends GameEntity,M,I>(recording:GameRecording<E,M,I>,options:{
  game:string; update:GameUpdate<E,M,I>; validate?:(value:unknown)=>boolean;
  onFrame?:(state:GameSnapshot<E,M>)=>void;
}):GameSnapshot<E,M>;
export interface Matchmaker {
  readonly size:number;
  join(identity:string,mode?:string):boolean;
  ready(identity:string,value?:boolean):boolean;
  take(mode?:string):readonly string[]|null;
  leave(identity:string):boolean;
}
export function createMatchmaker(options?:{size?:number;minimum?:number;capacity?:number}):Matchmaker;
