export interface LevelModel<S,I,P> {
  readonly state:S;
  step(input:I):unknown;
  snapshot():P;
  restore(snapshot:P):unknown;
  free?():void;
}
export interface Level<S,I,P> {
  readonly id:string;
  readonly moves:readonly {readonly name:string; readonly ticks:number; readonly input:I}[];
  create(seed:number):LevelModel<S,I,P>;
  goal(state:S):boolean;
  failed?(state:S):boolean;
  key(state:S):string|number;
  score?(state:S):number;
}
export interface Route {
  version:1;
  level:string;
  seed:number;
  ticks:number;
  steps:{move:string;ticks:number}[];
}
export interface SearchOptions {
  seed?:number;
  maxTicks?:number;
  maxSteps?:number;
  width?:number;
  signal?:{throwIfAborted():void};
}
export type LevelResult = {status:'solved'; simulated:number; route:Route} |
  {status:'unresolved'; simulated:number};
export function solveLevel<S,I,P>(level:Level<S,I,P>,options?:SearchOptions):LevelResult;
export function replayRoute<S,I,P>(level:Level<S,I,P>,route:Route):{verified:boolean;tick:number};
