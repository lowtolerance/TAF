/** Trusted worker module, running only in a Node child. */
export function serveWorker<S,I,O>(prepare:(source:S)=>((input:I)=>O | Promise<O>) |
  Promise<(input:I)=>O | Promise<O>>):void;
export interface AppProcess<I,O> {
  readonly pid:number | null;
  readonly ready:boolean;
  readonly load:number;
  readonly build:string;
  readonly release:'primary' | 'alternate';
  request(input:I, options?:{signal?:AbortSignal}):Promise<O>;
}
export interface ProcessHost<S,I,O> {
  readonly current:AppProcess<I,O> | undefined;
  readonly pending:AppProcess<I,O> | undefined;
  readonly version:number;
  stage(source:S,release?:'primary' | 'alternate'):Promise<AppProcess<I,O>>;
  stagePrevious():Promise<AppProcess<I,O>>;
  discard(ticket:AppProcess<I,O>):void;
  commit(ticket:AppProcess<I,O>):void;
  close():Promise<void>;
}
export function createProcessHost<S,I,O>(entry:URL,options:{
  alternate?:URL;
  probe(source:S):I;
  validate(output:unknown,input:I,source:S):boolean;
  onEvent?(event:Readonly<{type:'staged'|'published'|'failed'|'recovered'|'unavailable';version:number;pid:number|null}>):void;
  maxBytes?:number;
  capacity?:number;
  startMs?:number;
  timeoutMs?:number;
  drainMs?:number;
  /** V8 old generation per child, 32–4096 MiB. Omit to keep Node defaults.
   * Other heap spaces, native allocations and total process memory are separate. */
  maxOldSpaceMiB?:number;
}):ProcessHost<S,I,O>;
