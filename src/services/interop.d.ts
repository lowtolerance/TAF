export type Grant = 'presence' | 'offer' | 'watch' | 'join' | 'share' | 'spectate';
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
export type ViewMode = 'pip' | 'full';
export type ViewOffer = Readonly<{token:string; modes:readonly ViewMode[]}>;
export interface ViewPolicy {
  tenant:string;
  topic:string;
  mode:ViewMode;
  viewer:{user:string; app:string};
  source:{user:string; app:string};
}
export interface ViewFeed {
  update(lines:readonly string[]):boolean;
  close():void;
}
export interface SpectatorView {
  read():Readonly<{mode:ViewMode;revision:number;lines:readonly string[]}> | undefined;
  setMode(mode:ViewMode):boolean;
  close():void;
}
export interface NoticeOptions {level?:Level; ttlMs?:number}
export type AppEvent = Readonly<{user:string; app:string; topic:string; text:string} &
  ({kind?:undefined} | {kind:'notice';level:Level;expiresAt:number;view?:ViewOffer})>;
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
  notify(topic:string, text:string, options?:NoticeOptions): void;
  shareView(topic:string, text:string, options?:NoticeOptions): ViewFeed;
  openView(token:string, mode:ViewMode, onChange?:()=>void): SpectatorView | undefined;
}
export interface Hub {
  open(options:PortOptions): AppPort;
  sweep(): void;
  stats(): Record<'ports'|'subscriptions'|'leases'|'queued'|'dropped'|'failures',number>;
}
export function createHub(options?:{
  canSee?:(viewer:string,subject:string,tenant:string)=>boolean;
  canView?:(request:ViewPolicy)=>boolean;
  now?:()=>number;
  leaseMs?:number;
}): Hub;
