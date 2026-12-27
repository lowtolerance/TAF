import type {CellFrame} from '../session/index.js';
import type {KeyInput} from '../ui/view.js';
import type {SurfaceDragEvent} from '../ui/node.js';
import type {SemanticItem} from '../ui/semantics.js';
import type {CaptureInspection} from '../testing/index.js';
import type {DebugReport} from './debug.js';

export interface PreviewSnapshot {
  profile:'web';
  frame:CellFrame;
  semantics:readonly SemanticItem[];
  inspector?:CaptureInspection;
  debug?:DebugReport;
}
type Modifiers = Partial<Pick<SurfaceDragEvent,'shift'|'alt'|'ctrl'>>;
export interface PreviewSession {
  /** Pause with 0, resume with 1 or choose slow motion. Requires clock:true. */
  speed(rate:0|0.1|0.25|0.5|1):boolean;
  /** Pause and advance by 1–1000 whole ms. Omit for the next framework timer
   * (at most 1000 ms, 16 ms if idle). Requires clock:true. */
  advance(ms?:number):boolean;
  /** False if closed, invalid, stale or the bounded input window is full. */
  key(input:KeyInput):boolean;
  click(col:number,row:number,pointerRevision:number,modifiers?:Modifiers):boolean;
  wheel(col:number,row:number,deltaRows:-1|1,pointerRevision:number,modifiers?:Modifiers):boolean;
  /** Forward successive Surface moves and end with the current frame's pointer token. */
  drag(event:SurfaceDragEvent,pointerRevision:number):boolean;
  /** Call when an outer gesture loses capture. Never synthesizes a release or click. */
  cancelDrag():boolean;
  resize(cols:number,rows:number):boolean;
  readonly finished:Promise<{error?:string}>;
  close():Promise<void>;
}
export interface PreviewSessionOptions {
  /** Host-owned service for a trusted live preview. Disposed on close. */
  openAudio?:(sounds:Record<string,unknown>)=>Promise<import('../services/audio.js').Audio>;
  directory?:string;
  entry?:string;
  exportName?:string;
  cols?:number;
  rows?:number;
  reducedMotion?:boolean;
  /** Effective limits of the enclosing display. No wire capabilities or services. */
  display?:{encoding:'cp437'|'utf8';color:16|256|'truecolor';pointer:boolean;drag:boolean;maxFPS:number};
  /** Enable playback controls for framework input waits and view animation.
   * Does not change native timers, explicit application clocks or diagnostics. */
  clock?:boolean;
  inspect?:boolean;
  debug?:boolean;
  /** Filter the worker environment and request V8 heap limits for trusted
   * hosted projects. The process working directory and OS privileges are shared. */
  hosted?:boolean;
  signal?:typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
  /** One detached cell frame at a time. The next draw waits for this callback. */
  onFrame(snapshot:PreviewSnapshot):void | Promise<void>;
}
/** Run a trusted development entry in a disposable cell session without a
 * network listener. Resolves after the first frame. Close when leaving the view. */
export function openPreviewSession(options:PreviewSessionOptions):Promise<PreviewSession>;
