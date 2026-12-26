import type {CellFrame} from '../session/index.js';
import type {KeyInput} from '../ui/view.js';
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
export interface PreviewSession {
  /** False if closed, invalid, stale or the bounded input window is full. */
  key(input:KeyInput):boolean;
  click(col:number,row:number,pointerRevision:number):boolean;
  resize(cols:number,rows:number):boolean;
  readonly finished:Promise<{error?:string}>;
  close():Promise<void>;
}
export interface PreviewSessionOptions {
  directory?:string;
  entry?:string;
  exportName?:string;
  cols?:number;
  rows?:number;
  reducedMotion?:boolean;
  inspect?:boolean;
  debug?:boolean;
  signal?:typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
  /** One detached cell frame at a time. The next draw waits for this callback. */
  onFrame(snapshot:PreviewSnapshot):void | Promise<void>;
}
/** Run a trusted development entry in a disposable cell session without a
 * network listener. Resolves after the first frame. Close when leaving the view. */
export function openPreviewSession(options:PreviewSessionOptions):Promise<PreviewSession>;
