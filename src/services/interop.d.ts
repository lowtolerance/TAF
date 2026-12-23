export type Grant = 'presence' | 'offer' | 'watch' | 'join';
export interface PortOptions {
  user: string;
  app: string;
  tenant?: string;
  signal?: AbortSignal;
  grants?: readonly Grant[];
  publish?: readonly string[];
  subscribe?: readonly string[];
}
export interface Presence { user: string; app: string; invite?: string | undefined }
export type Level = 'info' | 'warning';
export type AppEvent = Readonly<{user:string; app:string; topic:string; text:string} &
  ({kind?:undefined} | {kind:'notice';level:Level;expiresAt:number})>;
export type JoinResult = 'joined' | 'busy' | 'expired' | 'denied' | 'unavailable';
export interface AppPort {
  close(): void;
  enter(offer?: (caller:Readonly<{user:string;app:string}>) => boolean): void;
  renew(): boolean;
  leave(): void;
  watch(fn:(revision:number)=>void): () => void;
  readonly revision: number;
  snapshot(): Presence[];
  join(invitation:string): JoinResult;
  subscribe(topic:string, fn:(event:AppEvent)=>void): () => void;
  publish(topic:string, text:string): void;
  notify(topic:string, text:string, options?:{level?:Level;ttlMs?:number}): void;
}
export interface Hub {
  open(options:PortOptions): AppPort;
  sweep(): void;
  stats(): Record<'ports'|'subscriptions'|'leases'|'queued'|'dropped'|'failures',number>;
}
export function createHub(options?:{
  canSee?:(viewer:string,subject:string,tenant:string)=>boolean;
  now?:()=>number;
  leaseMs?:number;
}): Hub;
