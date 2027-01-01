export interface RbiFont { readonly w: number; readonly h: number; glyph(ch: string): Uint8Array | undefined }
export function rbiFont(cols: number, rows: number, limit?: number): RbiFont | undefined;
export const RIGHT: string;
export function loadWideFont(): Promise<void>;
export function wideFontReady(): boolean;
export function styled(rows: ArrayLike<number> & { map(run: (bits: number, y: number) => number): ArrayLike<number> }, style: number, size: { w: number; h: number }): ArrayLike<number>;
