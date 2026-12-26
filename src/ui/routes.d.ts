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
  authorize:(to:Destination)=>boolean|Promise<boolean>
  dispatch:(to:Destination)=>boolean|void|Promise<boolean|void>
  limit?:number
}):Navigation
