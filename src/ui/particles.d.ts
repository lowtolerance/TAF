import type { FrameSequence } from './frames.js';

export interface ParticleOptions {
  cols: number;
  rows: number;
  /** 1–1024 particles, with at most 65,536 plots across all steps. */
  count?: number;
  steps?: number;
  stepMs?: number;
  seed?: number;
  glyph?: string;
  fg?: number;
  bg?: number;
  /** Integer cells per step. The default field wraps at the edges. */
  dx?: number;
  dy?: number;
}

export type ParticlePlot = (sample: {
  readonly index: number;
  readonly step: number;
  readonly atMs: number;
  readonly x: number;
  readonly y: number;
}) => {x: number; y: number; glyph?: string; fg?: number} | null;

/** Precompute a sequence. An optional trusted synchronous plot can replace or
 * hide (return null) each point. Points outside the surface are clipped. */
export function particleFrames(options: ParticleOptions, plot?: ParticlePlot): FrameSequence;
