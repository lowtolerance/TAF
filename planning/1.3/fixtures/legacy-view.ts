// Compile-only. A structurally supplied 1.1 view, including its service and child types.
import type { AppView, Application } from '@lowtolerance/taf/runtime';
import type { Screen } from '@lowtolerance/taf/term/screen';
import type { KeyInput } from '@lowtolerance/taf/ui/view';

interface OldView<S extends object = {}> {
  readonly inputPending?: boolean;
  readonly screen: Screen;
  readonly cols: number;
  readonly rows: number;
  flush(): void;
  readonly signal: AbortSignal;
  readonly services: Readonly<S>;
  key(ms?: undefined, cancel?: AbortSignal): Promise<KeyInput>;
  key(ms?: number, cancel?: AbortSignal): Promise<KeyInput | null>;
  push<R>(child: OldApp<R>): Promise<Awaited<R>>;
  push<R, C extends object>(child: OldApp<R, C>, services: C): Promise<Awaited<R>>;
}
type OldApp<R, S extends object = {}> = (ui: OldView<S>) => R | Promise<R>;

declare const supplied: OldView<{title:string}>;
const mock: AppView<{title:string}> = supplied;
declare const app: Application<number, {title:string}>;
app(mock);
