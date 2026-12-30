import type { Application } from '../runtime/index.js';
import type { KeyInput } from '../term/input.js';

// Structural, so a project without the DOM library can still compile.
export interface PageElement {
  querySelector(selector: string): any;
  querySelectorAll(selector: string): any;
  readonly ownerDocument: any;
}
/** The shape returned by createPageAudio in @lowtolerance/taf-audio/web/page. */
export interface PageAudio {
  readonly service: object;
  readonly running: boolean;
  /** Called on every gesture, so it must be safe to repeat. */
  start(): unknown;
  close?(): void;
}
export interface GridOptions {
  /** Preferred cell width in CSS pixels. Defaults to 10. */
  cellWidth?: number;
  /** Smaller screens shrink their cells to keep this many columns. Defaults to 40. */
  minCols?: number;
  /** Defaults to 14. */
  minRows?: number;
}
export interface TouchKey {
  readonly key: string;
  readonly label: string;
}
export interface TouchPad {
  /** One to four actions in primary-first order. Directions are supplied by the pad. */
  readonly buttons: readonly TouchKey[];
  /** Up to two additional keys, for example Map and Pause. */
  readonly system?: readonly TouchKey[];
}
/** Styles for a custom host's data-taf="keys" container. Included by taf build --web. */
export const touchPadStyle: string;
export interface TouchContact {
  readonly id: 0 | 1;
  readonly phase: 'down' | 'move' | 'up' | 'cancel';
  readonly col: number;
  readonly row: number;
}
export interface TouchService {
  subscribe(listener: (event: TouchContact) => void): () => void;
}
export type GamepadButton = 'south'|'east'|'west'|'north'|'leftBumper'|'rightBumper'|'leftTrigger'|'rightTrigger'|
  'select'|'start'|'leftStick'|'rightStick'|'up'|'down'|'left'|'right';
export type GamepadMap = Readonly<Partial<Record<GamepadButton,string>>>;
export interface GamepadInput {
  /** Current focused controller after its dead zone, without device identifiers. */
  readonly state?: Readonly<{x:number; y:number; rx:number; ry:number;
    leftTrigger:number; rightTrigger:number; buttons: readonly GamepadButton[]}>;
}
export interface MountOptions<S extends object> extends GridOptions {
  /** Contains elements marked data-taf="screen" (a canvas), "typing" (an input), "reading" and "live". */
  root: PageElement;
  /** Names this app's saved settings in the browser. Use the manifest ID. */
  id?: string;
  /** Merged over the page's own services: page, locale, data and audio. */
  services?: S;
  /** Up to eight application shortcuts. Invalid rows fall back to standard keys. */
  touchKeys?: readonly TouchKey[];
  /** Sliding eight-way movement and action clusters. Takes precedence over touchKeys. */
  touchPad?: TouchPad;
  /** Send two independent contacts to services.touch on the canvas. */
  multiTouch?: boolean;
  gamepad?: boolean | GamepadMap;
  audio?: PageAudio;
  /** Show Bitmap components as pixels over their cells. Defaults to true. */
  pixels?: boolean;
  /** Offer the page's explicit MIDI permission control. Defaults to false. */
  midi?: boolean;
  /** Expose the public fragment dialog and validated import. Defaults to false. */
  share?: boolean;
  onExit?(result: unknown): void;
  /** Without a handler the error rejects `done`. */
  onError?(error: Error): void;
}
export interface MountedApp {
  /** End the session and remove every listener and timer. Safe to repeat. */
  close(): void;
  focus(): void;
  readonly done: Promise<void>;
}
/** Run one trusted app inside this page, with no server. Each call is a separate session. */
export function mount<R, S extends object>(app: Application<R, S>, options: MountOptions<S>): MountedApp;
/** Choose a grid for a box measured in CSS pixels. */
export function gridSize(width: number, height: number, options?: GridOptions): {cols: number; rows: number};
/** Translate a browser keydown. Undefined leaves the shortcut to the browser. */
export function browserKey(event: {key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean; isComposing?: boolean}): KeyInput | undefined;
/** A settings adapter over localStorage or a compatible store. */
export function pageStorage(prefix: string, storage?: {getItem(key: string): string | null; setItem(key: string, value: string): void}): {
  load(key: string): string | undefined;
  save(key: string, previous: string | undefined, value: string): boolean;
};
