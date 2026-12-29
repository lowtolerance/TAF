import type {FrameSequence} from '../ui/frames.js';
import type {CameraKey, Scene} from './scene.js';
import type {CellLabel} from './index.js';

export interface CameraSequenceOptions {
  /** Positive integer milliseconds per frame, including the final hold. */
  durationsMs: readonly number[];
  tier?: 'ansi16' | 'indexed256' | 'truecolor';
  cols?: number;
  rows?: number;
  labels?: readonly CellLabel[];
  smooth?: boolean;
}

/** Sample camera keys in milliseconds, starting at zero, into detached Cutscene frames. */
export function bakeCameraSequence(
  scene: Scene, keys: readonly CameraKey[], options: CameraSequenceOptions
): FrameSequence;
