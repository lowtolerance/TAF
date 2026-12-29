import type {Screen} from './screen.js';
import type {KeyInput} from './input.js';
export interface WorkspaceView {
  screen:Screen; flush():void; key(ms?:number):Promise<KeyInput|null>; readonly signal?:AbortSignal;
}
export interface WorkspaceTask<T=any> {
  title:string;
  background?:boolean;
  start(time:number):T;
  valid(state:unknown):boolean;
  summary?(state:T,time:number):string;
  input?(state:T,key:KeyInput,time:number):void;
  tick?(state:T,time:number):void;
  available?():boolean;
  open?(ui:WorkspaceView):Promise<'parked'|void>;
  stop?():void|Promise<void>;
  paint?(screen:Screen,state:T,time:number):void;
}
export function workspace(options:{
  owner:string; apps:Record<string,WorkspaceTask>;
  load(owner:string):string|null|undefined; save(owner:string,value:string):void;
  now?:()=>number;ttl?:number;limit?:number;
}):{
  readonly hosted:boolean;readonly available:boolean;readonly active:string|null;readonly interrupted:boolean;
  list():{id:string;title:string;status:string;detail:string}[];
  enter():void;leave():void;select(id:string|null):void;stop(id:string):void;
  launch(ui:WorkspaceView):Promise<'closed'|'parked'|'locked'>;
  discard(id:string):Promise<void>;
  dispatch(key:KeyInput):void;tick():void;paint(screen:Screen):void;detach():void;
};
export function taskSwitcher(ui:WorkspaceView,
  desk:ReturnType<typeof workspace>,options?:{title?:string;initialTask?:string;onError?:(error:unknown,id:string)=>void;read?:(ms:number)=>Promise<KeyInput|null>}):Promise<void>;
