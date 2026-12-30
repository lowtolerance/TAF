type Signal = typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
export interface Destination {
  readonly name:string
  readonly path:string
  readonly params:Readonly<Record<string,string>>
}
export interface Navigation {
  register(route:{name:string,path:string}):()=>void
  resolve(path:string):Destination|null
  href(name:string,params?:Record<string,string>):string|null
  open(path:string):Promise<boolean>
  back():Promise<boolean>
  forward():Promise<boolean>
  readonly current:Destination|null
}
export function canonicalPath(value:unknown):string|null
export function createNavigation(options:{
  /** Only true authorizes a visit. Recheck the caller again at the actual launch. */
  authorize:(to:Destination)=>boolean|Promise<boolean>
  /** Await all child work. Returning false leaves history untouched. */
  dispatch:(to:Destination)=>boolean|void|Promise<boolean|void>
  limit?:number
  /** Ends this caller's navigator. Dispatch must also honor the caller lifetime. */
  signal?:Signal
}):Navigation & {
  /** Record a native transition after authorization without dispatching again. */
  record(path:string):Promise<boolean>
  /** Session-local history. Stale entries are represented by null. */
  snapshot():Readonly<{index:number,paths:readonly (string|null)[]}>
}
