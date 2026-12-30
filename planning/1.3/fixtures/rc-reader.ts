// Compile-only counterexample. RC1 permits relying on a required boolean.
import type { AppView } from '@lowtolerance/taf/runtime';

export const unguarded = (ui: AppView): boolean => ui.canCheckpoint;
export const guarded = (ui: AppView): boolean => ui.canCheckpoint === true;
