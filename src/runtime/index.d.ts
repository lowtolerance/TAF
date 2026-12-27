import type { TerminalSession } from '../session/index.js';
import type { KeyInput, ViewHost } from '../ui/view.js';

/** An app receives only its view and the services its caller supplied. */
export interface AppView<S extends object = {}> extends ViewHost {
  readonly signal: AbortSignal;
  readonly capabilities: import('../term/client.js').ViewCapabilities;
  readonly canCheckpoint: boolean;
  readonly services: Readonly<S>;
  key(ms?: undefined, cancel?: AbortSignal): Promise<KeyInput>;
  key(ms?: number, cancel?: AbortSignal): Promise<KeyInput | null>;
  push<R>(child: Application<R>): Promise<Awaited<R>>;
  push<R, C extends object>(child: Application<R, C>, services: C): Promise<Awaited<R>>;
}

export type Application<R = void, S extends object = {}> = (ui: AppView<S>) => R | Promise<R>;
export function runApp<R>(session: TerminalSession, app: Application<R>): Promise<Awaited<R>>;
export function runApp<R, S extends object>(
  session: TerminalSession, app: Application<R, S>, services: S
): Promise<Awaited<R>>;

export interface LiveOptions<T> {
  /** Invoked after the final user releases this generation. */
  dispose?(value: T): void | Promise<void>;
  onError?(error: unknown): void;
}
export interface LiveControl<I> {
  readonly version: number;
  readonly pending: boolean;
  stage(raw: I): void;
  commit(): boolean;
  close(): void;
}
export interface LiveResource<I, T> extends LiveControl<I> {
  discard(): boolean;
  readonly current: T;
  acquire(): { readonly value: T; readonly version: number; release(): void };
}
export function createLiveResource<I, T>(initial: I, options: LiveOptions<T> & {
  prepare(raw: I, signal: AbortSignal): T;
}): LiveResource<I, T>;
export function createLiveResource<T>(initial: T, options?: LiveOptions<T>): LiveResource<T, T>;

export interface LiveApp<I, R, S extends object> extends LiveControl<I> {
  readonly app: Application<R, S>;
}
export function createLiveApp<I, R, S extends object = {}>(initial: I, options: LiveOptions<Application<R, S>> & {
  prepare(source: I, signal: AbortSignal): Application<R, S>;
}): LiveApp<I, R, S>;
export function createLiveApp<R, S extends object = {}>(
  initial: Application<R, S>, options?: LiveOptions<Application<R, S>>
): LiveApp<Application<R, S>, R, S>;

export function watchJsonFile(path: string | URL, resource: { stage(value: unknown): void }, options?: {
  intervalMs?: number;
  maxBytes?: number;
  onStage?(): void;
  onError?(error: unknown): void;
}): () => void;

export interface Generation<C, T, R = void> {
  readonly schema: number;
  start(context: C, signal: AbortSignal): T;
  validate(state: T, context: C): boolean;
  save?(state: T): unknown;
  restore?(data: unknown, sourceSchema: number, context: C, signal: AbortSignal): T;
  step?(ui: C, state: T, signal: AbortSignal): Promise<{done:true; value:R} | {checkpoint:boolean; done?:false}>;
}
export interface AppHandle<C,T,G> {
  readonly state: T;
  readonly implementation: G;
  readonly signal: AbortSignal;
  readonly version: number;
  checkpoint(context: C): boolean;
  close(): void;
}
export interface RegisteredApp<I,C,T,G,R = unknown> extends LiveControl<I> {
  discard(): boolean;
  readonly current: G;
  readonly active: number;
  open(context: C, options?: {signal?:AbortSignal; canMigrate?():boolean}): AppHandle<C,T,G>;
  app(ui: C & AppView): Promise<R>;
}
export interface AppRegistry {
  register<I,C,T,R = void>(name:string, initial:I, options:LiveOptions<Generation<C,T,R>> & {
    policy?: 'drain' | 'resume';
    prepare(source:I, signal:AbortSignal): Generation<C,T,R>;
  }):RegisteredApp<I,C,T,Generation<C,T,R>,R>;
  register<C,T,R>(name:string, initial:Generation<C,T,R>, options?:LiveOptions<Generation<C,T,R>> &
    {policy?:'drain' | 'resume'}):RegisteredApp<Generation<C,T,R>,C,T,Generation<C,T,R>,R>;
  get(name:string):RegisteredApp<unknown,unknown,unknown,unknown> | undefined;
  inspect():{name:string; version:number; pending:boolean; active:number}[];
  close():void;
}
export function createAppRegistry(options?: {
  maxBytes?:number;
  onEvent?(event:Readonly<{name:string; type:'migrated'|'rejected'|'published'; from:number; to:number}>):void;
}):AppRegistry;

export function readJsonFile(path:string | URL, options?:{maxBytes?:number}):Promise<unknown>;
export interface UpdateReview {
  readonly name:string;
  readonly policy:'drain' | 'resume';
  readonly active:number;
  readonly version:number;
  readonly revision:number;
  readonly current:readonly string[];
  readonly pending:readonly string[] | null;
  readonly previous:readonly string[] | null;
}
export interface ManagedApp<I,C,T,G,R> extends Pick<RegisteredApp<I,C,T,G,R>, 'open' | 'app'> {
  inspect():UpdateReview;
  stage(raw:I, revision:number):UpdateReview;
  apply(revision:number):UpdateReview;
  discard(revision:number):UpdateReview;
  rollback(revision:number):UpdateReview;
}
export interface ServiceReview extends Omit<UpdateReview,'policy'> {
  readonly policy:'checkpoint';
  readonly receipt:string|null;
  readonly fenced:boolean;
  readonly health:'unchecked'|'healthy'|'recovered'|'fenced';
}
export interface ManagedService<I> {
  inspect():ServiceReview;
  stage(raw:I,revision:number):ServiceReview;
  apply(revision:number):ServiceReview;
  discard(revision:number):ServiceReview;
  rollback(revision:number):ServiceReview;
}
export interface UpdateManager {
  registerService<I>(name:string,initial:I,options:{
    describe(source:I):readonly string[];
    compatible(current:I,next:I):boolean;
    canCommit():boolean;
    checkpoint(current:I,next:I):string;
    release(receipt:string):boolean;
    acquire(source:I,receipt:string,recovering:boolean):boolean;
    healthy?(source:I,receipt:string,recovering:boolean):boolean;
    commit?(source:I,receipt:string):boolean;
    active?():number;
  }):ManagedService<I>;
  register<I,C,T,R = void>(name:string, initial:I, options:LiveOptions<Generation<C,T,R>> & {
    policy?:'drain' | 'resume';
    describe(source:I):readonly string[];
    prepare(source:I, signal:AbortSignal):Generation<C,T,R>;
  }):ManagedApp<I,C,T,Generation<C,T,R>,R>;
  inspect():(UpdateReview | ServiceReview)[];
  close():void;
}
export function createUpdateManager(options?:{
  maxBytes?:number;
  sourceBytes?:number;
  onEvent?(event:Readonly<{name:string; type:'staged'|'discarded'|'published'|'rolledBack'|'fenced'|'invalid'|'migrated'|'rejected'; from:number; to:number}>):void;
}):UpdateManager;

/** Bind a host lifetime to a new runApp or ui.push entry, including nested apps. */
export function scopeApplication<R,S extends object = {}>(app: Application<R,S>,signal: AbortSignal): Application<R,S>;
