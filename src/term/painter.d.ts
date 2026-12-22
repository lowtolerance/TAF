import type { CellStyle, Screen } from './screen.js';

export const VGA: number[];
type Target = Pick<Screen, 'cols' | 'rows' | 'set'>;
export class Canvas {
  constructor(cols?: number, rows?: number);
  cols: number;
  rows: number;
  ch: string[];
  fg: number[];
  bg: number[];
  at: number[];
  cursorRow?: number;
  ensure(rows: number): void;
  set(x: number, y: number, ch: string, fg: number, bg: number, at: number): void;
  trim(): this;
  blit(screen: Target, top: number, dx: number, dy: number, width: number, height: number): void;
}

export interface PainterOptions {
  x0?: number;
  y0?: number;
  width?: number;
  height?: number;
  base?: CellStyle;
  wrap?: boolean;
  classic?: boolean;
  ice?: boolean;
}

export class Painter {
  constructor(target: Target, options?: PainterOptions);
  readonly target: Target;
  x0: number;
  y0: number;
  width: number;
  height: number;
  base: Required<CellStyle>;
  wrap: boolean;
  classic: boolean;
  ice: boolean;
  x: number;
  y: number;
  saved: {x: number; y: number};
  fg: number;
  bg: number;
  at: number;
  fgIdx: number | null;
  bgIdx: number | null;
  reset(): void;
  colors(): Required<CellStyle>;
  put(ch: string): void;
  write(text: string): void;
  newline(): void;
  moveTo(x: number, y: number): void;
  moveBy(dx: number, dy: number): void;
  clearScreen(): void;
  clearEol(): void;
}
