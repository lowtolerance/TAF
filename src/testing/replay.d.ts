import type { Application } from '../runtime/index.js';
import type { CaptureOptions, CaptureStep, AppCapture } from './index.js';
import type { CaptureSnapshot } from './compare.js';

export interface InteractionTrace {
  schema: 1;
  options: Required<Pick<CaptureOptions, 'profile' | 'cols' | 'rows' | 'plain' | 'mouse' | 'reducedMotion'>> & {seed?:number};
  steps: CaptureStep[];
  /** Startup followed by each settled input. Includes the final transcript for byte profiles. */
  checkpoints: {snapshot: CaptureSnapshot; exited: boolean}[];
}
export interface Recording<R> {
  capture: AppCapture<R>;
  /** Contains inputs and visible output. Use only with synthetic data. */
  trace: InteractionTrace;
}
export type RecordOptions = Omit<CaptureOptions, 'clock' | 'steps'> & (
  | {steps?: readonly CaptureStep[]; next?: never}
  /** Choose each input from detached evidence. Return undefined to finish recording. */
  | {steps?: never; next(snapshot: CaptureSnapshot, index: number): CaptureStep | undefined}
);
export type ReplayOptions = Pick<CaptureOptions, 'inspect' | 'debug' | 'timeoutMs' | 'resources'>;
export function recordApp<R>(app: Application<R>, options?: RecordOptions): Promise<Recording<R>>;
export function recordApp<R, S extends object>(app: Application<R,S>, options: RecordOptions & {services:S}): Promise<Recording<R>>;
/** Rejects with TAF_REPLAY, step (0 for startup), a snapshot diff for divergence
 * and the current run's debug report when requested. */
export function replayApp<R>(app: Application<R>, trace: InteractionTrace, options?: ReplayOptions): Promise<AppCapture<R>>;
export function replayApp<R, S extends object>(app: Application<R,S>, trace: InteractionTrace, options: ReplayOptions & {services:S}): Promise<AppCapture<R>>;
