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
