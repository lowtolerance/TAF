import type { ScreenSnapshot } from '../term/screen.js';
import type { Frame } from './node.js';
import type { TransitionKind } from './timeline.js';
import type { MotionMode } from './view.js';

/** Compose a detached frame at normalized progress 0..1. A resize or static mode settles immediately. */
export function composeTransition(outgoing: Frame, incoming: Frame, progress: number, options?: {
  transition?: TransitionKind;
  mode?: MotionMode;
  /** Unsigned 32-bit seed for a deterministic dissolve, default 0. */
  seed?: number;
}): ScreenSnapshot & {coverage?:Uint8Array};
