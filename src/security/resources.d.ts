import type {Json,Settings,SettingsAdapter} from '../services/settings.js';

export interface ResourceLimits {
  /** Per tenant, app, user and store kind, including record metadata. Default 16384. */
  readonly storageBytes?:number;
  /** Per detached JSON request or reply. Default 16384. */
  readonly maxBytes?:number;
  /** Shared across an invocation's handles, including rejected attempts. Default 1024. */
  readonly maxCalls?:number;
  /** Outstanding operations for one invocation. Default 8. */
  readonly maxPending?:number;
  /** Outstanding operations across this host. Default 256. */
  readonly maxPendingTotal?:number;
  /** Per-operation deadline in milliseconds. Default 5000. */
  readonly timeoutMs?:number;
}
export interface ResourceScope {
  readonly tenant:string;
  readonly user:string;
  readonly app:string;
  readonly generation:number;
  readonly signal:AbortSignal;
}
export interface ResourceOperation {
  readonly service:string;
  readonly operation:string;
  /** Trusted host callback. Validate the payload, scope and destination. Honor signal cancellation. */
  readonly handle:(scope:ResourceScope,input:Json)=>Json|Promise<Json>;
}
export interface GuardedService {
  call(operation:string,input:Json):Promise<Json>;
}
export interface ResourceOptions {
  readonly adapter?:SettingsAdapter;
  readonly operations?:readonly ResourceOperation[];
  readonly limits?:ResourceLimits;
}
export function createResources(options?:ResourceOptions):{
  supports(name:string):boolean;
  open(scope:ResourceScope,grants:readonly string[],
    check:(service:string,operation:string,phase?:'return'|'commit')=>void,
    deny:(service:string,operation:string,reason:string)=>never
  ):Readonly<Record<string,Settings|GuardedService>>;
};
