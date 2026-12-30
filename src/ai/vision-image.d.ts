/** One static, 8-bit, non-interlaced PNG or packed, row-major RGBA pixels. */
export type ImageSource = Uint8Array | {width:number;height:number;rgba:Uint8Array};
export interface ImageInspection {
  width:number;
  height:number;
  /** Re-encoded opaque RGB pixels, composited onto black. */
  png:Uint8Array;
  summary:string;
  /** Row-major ANSI 16 background indices for cells twice as tall as wide. */
  preview:{cols:number;rows:number;cells:Uint8Array};
}
/** Node only. Rejects >5 MiB PNGs, axes over 4096 or more than 1,048,576 pixels. */
export function inspectImage(input:ImageSource):ImageInspection;
