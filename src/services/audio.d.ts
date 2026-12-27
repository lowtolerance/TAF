export type Channel = 'effects'|'music'|'ambience';
export interface Cue {
  readonly active:boolean;
  readonly paused:boolean;
  pause():void;
  resume():void;
  stop():void;
}
export interface AudioAdapter {
  /** Estimated output delay in milliseconds. Tick cues also honor backpressure. */
  readonly latencyMs?:number;
  readonly blocked?:boolean;
  /** True for adapters that schedule and cancel starts themselves. Others use a bounded host timer. */
  readonly scheduled?:boolean;
  start(token:symbol,id:string,ended:()=>void,options:Readonly<{channel:Channel;level:number;delayMs?:number;maxLateMs?:number}>):void;
  pause?(token:symbol):void;
  resume?(token:symbol):void;
  setLevel?(token:symbol,level:number):void;
  stop(token:symbol):void;
}
export interface Audio {
  readonly latencyMs?:number;
  readonly blocked?:boolean;
  readonly muted:boolean;
  readonly supported:boolean;
  mute(value?:boolean):void;
  supports(channel:Channel):boolean;
  setLevel(channel:Channel,level:number):boolean;
  /** Relative start delay in milliseconds (0–1000). Late budgets apply after the requested delay. */
  play(id:string,options?:{channel?:Channel;transient?:boolean;delayMs?:number;maxLateMs?:number}):Cue;
  stopAll():void;
  dispose():void;
}
export interface AudioOptions {
  granted?:boolean; consent?:boolean; effects?:boolean; music?:boolean; ambience?:boolean;
  adapter?:AudioAdapter; assets?:readonly string[]; limit?:number;
  /** JSX consumers may compile without either Node or DOM ambient declarations. */
  signal?:typeof globalThis extends {AbortSignal: {prototype:infer S}} ? S : never;
}
export function createAudio(options?:AudioOptions):Audio;
