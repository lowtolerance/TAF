import type { CellStyle, Screen } from './screen.js';
import type { Painter } from './painter.js';

export type Slot = {code: string; w: number} & (
  | {type: 'item' | 'region'; n: number}
  | {type: 'item'; key: string}
  | {type: 'live'; id: string; h: number}
);
export interface MciOptions {
  mode?: 'full' | 'colors' | 'none';
  ansi?: boolean;
  theme?: Record<string, number>;
  values?: Record<string, string | number | (() => string | number)>;
  slot?(slot: Slot, x: number, y: number, colors: Required<CellStyle>): void;
}
export const DOS_TO_ANSI: number[];
export function paintFrom(painter: Painter, text: string, index: number, options?: MciOptions): number;
export function paint(painter: Painter, text: string, options?: MciOptions): void;
export function drawMci(screen: Screen, x: number, y: number, text: string,
  options?: MciOptions & {base?: CellStyle; width?: number}): number;
export function stripMci(text: string, options?: MciOptions): string;
export function mciWidth(text: string, options?: MciOptions): number;
