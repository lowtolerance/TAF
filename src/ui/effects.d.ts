import type { MotionController } from './view.js';
import type { TimelineSpec, TransitionKind } from './timeline.js';

export type EffectProfile = Partial<Pick<MotionController,'mode'|'fps'>>;
export interface EffectOptions {
  id: string;
  targets: readonly string[];
  durationMs?: number;
}
/** Create a reusable reveal. Pass the owning motion controller for cadence-aware fallback. */
export function createReveal(options: EffectOptions & {
  transition?: TransitionKind;
}, profile?: EffectProfile): TimelineSpec;
/** Accent a foreground or background, then return to the supplied base color. */
export function createPulse(options: EffectOptions & {
  property?: 'fg'|'bg';
  base: number;
  accent: number;
}, profile?: EffectProfile): TimelineSpec;
