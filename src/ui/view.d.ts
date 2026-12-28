import type { TimelineSpec, TimelinePlayer } from './timeline.js';
import type { Theme } from './theme.js';
import type { Screen } from '../term/screen.js';
import type { Bounds } from './draw.js';
import type { Tree, SurfaceDragEvent } from './node.js';

export interface KeyInput {
  name: string;
  ch?: string;
  text?: string;
  row?: number;
  col?: number;
  ctrl?: boolean;
  super?: boolean;
  hyper?: boolean;
  meta?: boolean;
  capsLock?: boolean;
  numLock?: boolean;
  shiftedKey?: string;
  baseKey?: string;
  alt?: boolean;
  shift?: boolean;
  seq?: string;
}

export interface KeyEvent {
  readonly type: 'key';
  readonly key: KeyInput;
  readonly target?: string;
  readonly currentTarget?: string;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface FocusEvent {
  readonly type: 'focus' | 'blur';
  readonly target: string;
  readonly relatedTarget?: string;
}

export interface WidgetEvent<T, K extends 'activate' | 'change' | 'sort'> {
  readonly type: K;
  readonly target: string;
  readonly key: KeyInput;
  readonly value: T;
}

export type Handler<E> = (event: E) => void | Promise<void>;
export type Change<T> = Handler<WidgetEvent<T, 'change'>>;
export type Activate<T> = Handler<WidgetEvent<T, 'activate'>>;

export type MotionMode = 'full' | 'reduced' | 'off';
export interface MotionOptions {
  mode?: MotionMode;
  /** Measure individual channel sampling costs. Enabled by the local inspector. */
  profile?: boolean;
  /** Maximum scheduled cadence, 1–60 frames per second. */
  fps?: number;
  /** Total registered tracks per view, 1–64. */
  maxTracks?: number;
  /** Lower the per-draw replacement budget, 0–262144 cells. Zero always cuts. */
  maxCompositeCells?: number;
}
export type Playback = Omit<TimelinePlayer, 'sample' | 'nextUpdateIn'>;
export interface MotionInspection {
  status:TimelinePlayer['status'];
  tracks:number;
  positionMs:number;
  durationMs:number;
  hidden:boolean;
  skippedFrames:number;
  skippedMarkers:number;
  channelMs:readonly number[];
  audio?:{started:number; dropped:number; maxLagMs:number};
}
export interface MotionController {
  /** Bounded snapshots in registration order, without target or asset names. */
  inspect():readonly MotionInspection[];
  readonly mode: MotionMode;
  readonly fps: number;
  /** Snapshot cells composed and transitions cut for size or budget on the last draw. */
  stats(): {cells:number;cuts:number};
  setMode(mode: MotionMode): void;
  play(spec: TimelineSpec, options?: import('./node.js').TimelinePlaybackOptions): Playback;
  get(id: string): Playback | undefined;
  remove(id: string): boolean;
  dispose(): void;
}
export interface MotionScope {
  readonly motion: MotionController;
}

export interface LayoutInspection {
  readonly type:string;
  readonly x:number;
  readonly y:number;
  readonly w:number;
  readonly h:number;
  readonly active:readonly string[];
  readonly overflowX:boolean;
  readonly overflowY:boolean;
}
export interface ComponentInspection {
  readonly layout?:readonly LayoutInspection[];
  readonly components: readonly {
    readonly name:string;
    readonly depth:number;
    readonly hooks:readonly string[];
    readonly source?:{readonly fileName:string; readonly lineNumber:number; readonly columnNumber:number};
  }[];
  /** Zero-based index, or -1 when no control has focus. */
  readonly focusIndex:number;
  readonly focusCount:number;
}
export interface ComponentController {
  inspect(): ComponentInspection;
  /** Release component effects and motion resources. Safe to call more than once. */
  dispose(): void;
}
export interface ViewOptions {
  /** Schedule a later draw for a manual host. Synchronous updates coalesce. */
  onInvalidate?():void;
  onInspect?(snapshot:ComponentInspection):void;
  /** A bounded, read-only snapshot after each draw, without input or editor values. */
  onSemantics?(items:readonly import('./semantics.js').SemanticItem[]):void;
  /** Set to true to expose pointer dispatch on this controller. */
  pointer?: boolean;
  motion?: MotionOptions;
  initialFocus?: string;
  theme?: Theme;
  now?: () => number;
  onKey?: Handler<KeyEvent>;
  onResize?: Handler<KeyInput>;
}

export interface ViewController {
  readonly focused: string | undefined;
  /** Focus a control or return to a FocusScope's last eligible descendant. */
  focus(id: string): boolean;
  nextUpdateIn(): number | undefined;
  next(): boolean;
  previous(): boolean;
  draw(screen: Screen, tree: Tree, bounds?: Bounds): void;
  dispatch(key: KeyInput): Promise<boolean>;
}

type PointerFields = {
  readonly kind: 'pointer';
  readonly col: number;
  readonly row: number;
  readonly revision: number;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
};
export type DragPointerInput = PointerFields & {
  readonly action: 'move' | 'cancel';
  readonly button: 0;
  readonly deltaRows: 0;
};
export type PointerInput = PointerFields & (
  | {readonly action: 'press' | 'release'; readonly button: 0 | 1 | 2; readonly deltaRows: 0}
  | {readonly action: 'wheel'; readonly button: null; readonly deltaRows: -1 | 1}
);

export interface PointerViewController extends ViewController {
  readonly revision: number;
  invalidatePointer(): void;
  readonly dragEnabled: boolean;
  readonly drag?: SurfaceDragEvent;
  dispatchPointer(event: PointerInput | DragPointerInput): Promise<boolean>;
}

export interface SemanticView {
  describe(): import('./semantics.js').SemanticItem[];
}
export function createView(options: ViewOptions & {pointer:true}): PointerViewController & MotionScope & SemanticView & ComponentController;
export function createView(options?: ViewOptions): ViewController & MotionScope & SemanticView & ComponentController;

// UI-only TypeScript projects can omit both Node and DOM declarations.
type ReadSignal = typeof globalThis extends {AbortSignal: {prototype: infer S}} ? S : never;

export type ViewInput = {kind:'key'; key:KeyInput} | PointerInput;
export interface PointerReader {
  /** Present the current layout. Advance the revision whenever hit targets change. */
  flush(revision:number): void;
  /** Null on timeout or a superseded layout. This owns the same read slot as key(). */
  read(ms?:number, cancel?:ReadSignal): Promise<ViewInput | null>;
  close(): void;
}

export interface DragPointerReader {
  flush(revision:number, options?:{drag:boolean}): void;
  read(ms?:number, cancel?:ReadSignal): Promise<ViewInput | DragPointerInput | null>;
  close(): void;
}

export interface ViewHost {
  /** Host preference available before starting a nested app or first render. */
  readonly reducedMotion?:boolean;
  openPointer?(options:{drag:true}): DragPointerReader | undefined;
  openPointer?(): PointerReader | undefined;
  readonly inputPending?: boolean;
  readonly screen: Screen;
  readonly cols: number;
  readonly rows: number;
  key(ms?: number, cancel?: ReadSignal): Promise<KeyInput | null>;
  flush(): void;
  push<R>(child: (ui: ViewHost) => Promise<R>): Promise<R>;
}

export function createAnimationClock(options?: {quietMs?: number; now?: () => number}): {
  input(): void;
  time(): number;
  remaining(): number;
};

export interface ConfirmOptions {
  pointer?: boolean;
  title?:string;
  theme?:Theme;
  accept?:string;
  cancel?:string;
  resize?:string;
}
export interface ViewContext<T> {
  /** Per-view held state. Byte clients deliver discrete actions only. */
  readonly actions?: {held(name:string):boolean; clear():void};
  readonly simulation?: {
    readonly tick:number; readonly alpha:number; readonly dropped:number;
    readonly rejected:number; readonly pending:number; readonly paused:boolean;
    enqueue(action:string):boolean; pause():void; resume():void;
    /** Present when simulation.cues is supplied. Only cue during update. */
    readonly audio?: {
      readonly muted:boolean;
      /** Optional per-hit delay in milliseconds (0–1000) overrides the mapping. */
      cue(name:string,options?:{delayMs?:number}):boolean;
      mute(value?:boolean):void;
      reset():void;
      stats():{started:number;dropped:number;maxLagMs:number};
    };
  };
  readonly encoding:'utf8'|'cp437';
  /** Last move of the current gesture. Cleared automatically on release or cancellation. */
  readonly drag?: SurfaceDragEvent;
  /** Elapsed decorative time, excluding input quiet periods. */
  readonly animationMs: number;
  readonly cols: number;
  readonly rows: number;
  readonly focused: string | undefined;
  focus(id: string): boolean;
  /** Request a redraw after the current frame. Synchronous requests coalesce. */
  invalidate(): void;
  exit(value: T): void;
  confirm(message: string, options?: ConfirmOptions): Promise<boolean>;
}
export interface DispatchOptions {
  maxKeysPerTurn?: number;
  maxTurnMs?: number;
  now?: () => number;
}
export function createDispatchBudget(options?: DispatchOptions): {begin(): void; spent(): boolean};
export interface RunOptions<T> extends DispatchOptions {
  /** Opt the root development preview into bounded JSON state transfer.
   * Use a stable id (1–128 characters). Increment the positive version on schema changes.
   * Do not opt in views handling secrets. Ignored outside the development host. */
  previewState?: {id:string;version:number};
  /** Synthetic development sessions only. Opt in by component name to up to
   * eight own numeric/boolean props and eight zero-based state hook slots.
   * Never select secrets. Disabled for the view once it mounts a password field. */
  debugValues?: Readonly<Record<string,{props?:readonly string[];state?:readonly number[]}>>;
  onInspect?(snapshot:ComponentInspection):void;
  /** A bounded, read-only snapshot after each draw, without input or editor values. */
  onSemantics?(items:readonly import('./semantics.js').SemanticItem[]):void;
  /** Enable clicks and vertical scroll when the host grants mouse input. */
  pointer?: boolean;
  motion?: MotionOptions;
  coalesceFrames?: boolean;
  /** Skip remounting an identical, immutable tree only on coalesced intermediate frames. */
  reuseTree?: boolean;
  onFrame?(sample: {durationMs: number; coalesced: boolean; yieldDue: boolean}): void;
  initialFocus?: string;
  theme?: Theme;
  clear?: boolean;
  /** Pause animationMs after input. Default 0. */
  quietMs?: number;
  /** Monotonic milliseconds for animation and marquee phase. */
  now?: () => number;
  /** Redraw after this many milliseconds of idle input. Omit to wait indefinitely. */
  tickMs?: number;
  /** Fixed updates on the session clock. Mutually exclusive with tickMs. */
  simulation?: {
    tickRate?:number; maxFPS?:number; maxSteps?:number; maxActions?:number;
    /** Optional host service and fixed tick-to-asset mappings. */
    audio?:import('../services/audio.js').Audio;
    cues?:import('./node.js').TimelinePlaybackOptions['cues'];
    /** Active voices and pending cues per view. Default 4, range 1–16. */
    maxVoices?:number;
    update(dtMs:number,tick:number,actions:readonly string[],context:ViewContext<T> & MotionScope):void;
  };
  /** Map action names to unmodified keyboard aliases. Pair with onAction. */
  actions?: Readonly<Record<string, readonly string[]>>;
  onAction?(event:{name:string; phase:'tap'|'press'|'release'}, context:ViewContext<T> & MotionScope):void | Promise<void>;
  onKey?(event: KeyEvent, context: ViewContext<T> & MotionScope): void | Promise<void>;
  onResize?(context: ViewContext<T> & MotionScope): void | Promise<void>;
}
export type Render<T> = (context: ViewContext<T>) => Tree;
export type MotionRender<T> = (context: ViewContext<T> & MotionScope) => Tree;
export function runView<T = void>(ui: ViewHost, render: MotionRender<T>, options?: RunOptions<T>): Promise<T>;
export interface LocalRunOptions<T> extends RunOptions<T> {
  /** Host grant from bitmapSurface() for a full-screen Bitmap on this terminal. Omit for text. */
  bitmap?: import('./bitmap.js').BitmapGrant;
}
export function run<T = void>(render: MotionRender<T>, options?: LocalRunOptions<T>): Promise<T | undefined>;
export function confirm(ui: ViewHost, message: string, options?: ConfirmOptions): Promise<boolean>;
