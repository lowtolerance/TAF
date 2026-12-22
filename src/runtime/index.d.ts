import type { TerminalSession } from '../session/index.js';
import type { KeyInput, ViewHost } from '../ui/view.js';

/** An app receives only its view and the services its caller supplied. */
export interface AppView<S extends object = {}> extends ViewHost {
  readonly signal: AbortSignal;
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
