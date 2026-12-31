import type { Buffer } from 'node:buffer';
import type { RenderCaps } from './screen.js';

export type ProfileName = 'web' | 'modern' | 'ansi';
export interface Profile extends RenderCaps {
  name: string;
  term?: string;
  mouse?: 'none' | 'sgr' | 'legacy';
  boldBright: boolean;
  avoidLastCell: boolean;
}
export interface Capabilities extends Profile {
  /** Host assertion for this caller, independent of generic Kitty graphics. */
  indexedGraphics?: boolean;
  graphicsDisabled?: boolean;
  encode(text: string): Buffer;
  decode(bytes: Uint8Array): string;
}

export const PROFILES: Record<ProfileName, Profile>;
export const PALETTE16: [number, number, number][];
/** Defaults to ansi. Throws RangeError for an unknown profile name. */
export function makeCaps(base?: ProfileName, overrides?: Partial<Profile & Pick<Capabilities,'indexedGraphics'|'graphicsDisabled'>>): Capabilities;
export function capsForTerm(term?: string, env?: Record<string, string | undefined>): Capabilities;
/** ANSI16 projection for a logical TAF color, preserving the terminal default. */
export function classicColor(color:number):number;
export function nearest256(color: number): number;
export function nearest16(color: number): number;
export function sameColor(a: number, b: number, caps: RenderCaps, tolerance?: number): boolean;
export function colorSgr(color: number, background: boolean, caps: RenderCaps): string;
export function sgr(fg: number, bg: number, at: number, caps: RenderCaps): string;
