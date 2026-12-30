/** Include additional JSON attributes in a subtype, for example team or pose. */
export interface GameEntity {
  readonly id:number;
  readonly x:number;
  readonly y:number;
  readonly z?:number;
}
export interface GameSnapshot<E extends GameEntity=GameEntity,M=unknown> {
  readonly tick:number;
  readonly entities:readonly E[];
  readonly meta:M;
}
export type GameMove=readonly [number,number,number] | readonly [number,number,number,number];
export interface GamePacket<E extends GameEntity=GameEntity,M=unknown> extends GameSnapshot<E,M> {
  readonly streamId:string;
  readonly revision:number;
  /** A zero base denotes a self-contained keyframe. */
  readonly base:number;
  readonly moves:readonly GameMove[];
  readonly removed:readonly number[];
}
export interface GameStream<E extends GameEntity=GameEntity,M=unknown> {
  readonly streamId:string;
  readonly revision:number;
  publish<T extends E=E,U extends M=M>(
    snapshot:GameSnapshot<T,U>,include?:(entity:Readonly<T>)=>boolean
  ):GamePacket<T,U>;
  ack(revision:number):boolean;
  /** Force a new keyframe without reusing revision numbers. */
  reset():void;
}
export interface GameReplica<E extends GameEntity=GameEntity,M=unknown> {
  readonly revision:number;
  readonly state:GameSnapshot<E,M> | null;
  apply(packet:unknown):boolean;
  /** Position-only interpolation from the previous accepted frame to the latest. */
  interpolate(alpha:number):GameSnapshot<E,M> | null;
  /** Discard frames but retain the stream identity and high-water mark. */
  reset():void;
}
export interface GameStreamOptions {
  capacity?:number;
  streamId?:string;
}
export function createGameStream<E extends GameEntity=GameEntity,M=unknown>(
  options?:GameStreamOptions
):GameStream<E,M>;
export function createGameReplica<E extends GameEntity=GameEntity,M=unknown>(
  options?:GameStreamOptions
):GameReplica<E,M>;

export interface GamePredictor<S,I> {
  readonly state:Readonly<S>;
  readonly pending:number;
  predict(sequence:number,input:I):boolean;
  reconcile(ackSequence:number,authoritative:S):boolean;
}
export function createPredictor<S,I=unknown>(options:{
  initial:S;
  step:(state:Readonly<S>,input:Readonly<I>,sequence:number)=>S;
  capacity?:number;
  /** Highest processed sequence at the start of prediction, zero by default. */
  sequence?:number;
}):GamePredictor<S,I>;

export interface GameMessage<T> {
  readonly sequence:number;
  readonly payload:T;
}
export interface GameChannelPacket<T=unknown> {
  readonly ack:number;
  readonly reliable:readonly GameMessage<T>[];
  readonly disposable:readonly GameMessage<T>[];
}
export interface GameChannel<Outbound,Inbound=Outbound> {
  /** Number of reliable messages awaiting acknowledgement. */
  readonly pending:number;
  /** Return the lane sequence or zero if its reliable queue is full. */
  send(payload:Outbound,options?:{reliable?:boolean}):number;
  flush():GameChannelPacket<Outbound>;
  /** Newly delivered payloads, an empty list for a duplicate, or null on rejection. */
  receive(packet:unknown):readonly Inbound[] | null;
}
export function createGameChannel<Outbound=unknown,Inbound=Outbound>(
  options?:{capacity?:number}
):GameChannel<Outbound,Inbound>;
