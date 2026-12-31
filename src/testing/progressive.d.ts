import type {Application} from '../runtime/index.js';
import type {PresentationTier} from '../ui/progressive.js';
import type {SemanticItem} from '../ui/semantics.js';
import type {CellFrame} from '../session/index.js';
import type {CaptureStep} from './index.js';

export type ProgressiveScenario = 'plain' | PresentationTier | 'denied' | 'withdrawal';
export interface ProgressiveRun {
  scenario:ProgressiveScenario;
  cols:number;
  rows:number;
  checkpoints:number;
  pixels:boolean;
  wireBytes:number;
}
export interface ProgressiveCheckpoint {
  scenario:ProgressiveScenario;
  tier:'plain' | PresentationTier;
  cols:number;
  rows:number;
  step:number;
  exited:boolean;
  /** New plain output, reconstructed CP437 screen or current richer cells. */
  text:string;
  /** New transport bytes since the last checkpoint. Empty for web cells. */
  wireBase64:string;
  semantics:readonly SemanticItem[];
  frame:CellFrame;
}
/** Trusted headless checks. Supply app-specific state, action and announcement
 * assertions in check. Human review of artwork and physical clients is separate. */
export function assertProgressiveApp<R>(app:Application<R>, options?:{
  steps?:readonly Extract<CaptureStep,{key:string}|{advance:number|'frame'}>[];
  /** Revoke on a same-grid resize after this many steps. Defaults to startup. */
  withdrawAfter?:number;
  /** Require actual pixels at the withdrawal checkpoint, not just at startup. */
  requirePixels?:boolean;
  expectedResult?:Awaited<R>;
  check?:(point:ProgressiveCheckpoint)=>void;
}):Promise<{runs:ProgressiveRun[]}>;
