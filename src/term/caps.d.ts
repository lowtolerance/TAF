import type { Buffer } from 'node:buffer';
import type { RenderCaps } from './screen.js';

export type ProfileName = 'web' | 'modern' | 'ansi';
export interface Profile extends RenderCaps {
  name: string;
  term?: string;
  mouse?: 'none' | 'sgr' | 'legacy';
  /** Finest block characters to draw with. Set by term/client. */
  blocks?: 'half' | 'quadrant' | 'sextant';
  /** The terminal confirmed Sixel graphics. Set by term/client. */
  sixel?: boolean;
  boldBright: boolean;
  avoidLastCell: boolean;
}
export interface Capabilities extends Profile {
  encode(text: string): Buffer;
  decode(bytes: Uint8Array): string;
}

export const PROFILES: Record<ProfileName, Profile>;
export const PALETTE16: [number, number, number][];
/** Defaults to ansi. Throws RangeError for an unknown profile name. */
export function makeCaps(base?: ProfileName, overrides?: Partial<Profile>): Capabilities;
export function capsForTerm(term?: string, env?: Record<string, string | undefined>): Capabilities;
export function nearest16(color: number): number;
export function sameColor(a: number, b: number, caps: RenderCaps, tolerance?: number): boolean;
export function colorSgr(color: number, background: boolean, caps: RenderCaps): string;
export function sgr(fg: number, bg: number, at: number, caps: RenderCaps): string;
