export interface Cue {
  readonly active:boolean;
  stop():void;
}
export interface AudioAdapter {
  start(token:symbol,id:string,ended:()=>void):void;
  stop(token:symbol):void;
}
export interface Audio {
  readonly muted:boolean;
  readonly supported:boolean;
  mute(value?:boolean):void;
  play(id:string):Cue;
  stopAll():void;
  dispose():void;
}
export function createAudio(options?:{
  granted?:boolean; consent?:boolean; effects?:boolean;
  adapter?:AudioAdapter; assets?:readonly string[]; limit?:number; signal?:AbortSignal;
}):Audio;
