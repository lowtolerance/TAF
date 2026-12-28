export const DEFAULT: -1;
export const BOLD: 1, DIM: 2, ITALIC: 4, UNDERLINE: 8, BLINK: 16, REVERSE: 32;

export function rgb(r: number, g: number, b: number): number;
export function hex(value: string): number;
export function isRGB(color: number): boolean;
export function lerpColor(a: number, b: number, t: number): number;

export interface ScreenSnapshot {
  cols: number;
  rows: number;
  ch: string[];
  fg: Int32Array;
  bg: Int32Array;
  at: Uint8Array;
}

export interface Cell {
  ch: string;
  fg: number;
  bg: number;
  at: number;
}

export type CellStyle = Partial<Omit<Cell, 'ch'>>;
type TextColor = number | ((index: number, column: number) => number);
export interface TextStyle {
  fg?: TextColor;
  bg?: TextColor;
  at?: number;
}

export type BoxKind = 'single' | 'double' | 'round' | 'heavy' | 'block';
export interface BoxOptions {
  kind?: BoxKind;
  title?: string;
  titleStyle?: TextStyle;
  fillInside?: boolean;
}

/** The fields Screen.render reads from a terminal capability profile. */
export interface RenderCaps {
  encoding: 'utf8' | 'cp437';
  color: 16 | 256 | 'truecolor';
  boldBright?: boolean;
  avoidLastCell?: boolean;
  /** Native glyphs, equivalent background-first tiles (default UTF-8), or a lossy solid/ASCII fallback. */
  cellArt?: 'native' | 'balanced' | 'solid';
}

export class Screen implements ScreenSnapshot {
  constructor(cols?: number, rows?: number);
  cols: number;
  rows: number;
  ch: string[];
  fg: Int32Array;
  bg: Int32Array;
  at: Uint8Array;
  pch: (string | null)[];
  pfg: Int32Array;
  pbg: Int32Array;
  pat: Uint8Array;
  cursor: { x: number; y: number; visible: boolean };
  needsClear: boolean;
  sentCursor?: string | null;
  tolerance?: number;
  boxKindOf?: () => BoxKind | null | undefined;

  resize(cols: number, rows: number): void;
  /** Return a detached copy of the back buffer. Cursor state is separate. */
  snapshot(): ScreenSnapshot;
  restore(frame: ScreenSnapshot): void;
  invalidate(): void;
  clear(style?: CellStyle): void;
  set(x: number, y: number, ch: string, fg?: number, bg?: number, at?: number): void;
  get(x: number, y: number): Cell;
  put(x: number, y: number, text: string | number, style?: TextStyle): number;
  center(y: number, text: string | number, style?: TextStyle, x0?: number, w?: number): number;
  fill(x: number, y: number, w: number, h: number, ch?: string, style?: CellStyle): void;
  box(x: number, y: number, w: number, h: number, style?: CellStyle, options?: BoxOptions): void;
  showCursor(x: number, y: number): void;
  hideCursor(): void;
  /** Returns the unencoded diff, or an empty string if nothing changed. */
  render(caps: RenderCaps): string;
}
