import type { DecoderOptions, KeyDecoder } from './decoder.js';
import type { KeyInput } from './input.js';

export interface Layout {
  cols: number;
  rows: number;
  /** Advance on resize, focus target replacement or modal change. */
  revision: number;
}
type PointerFields = {
  kind: 'pointer';
  col: number;
  row: number;
  revision: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
};
export type PointerEvent = PointerFields & (
  | {action:'press' | 'release'; button:0 | 1 | 2; deltaRows:0}
  | {action:'wheel'; button:null; deltaRows:-1 | 1}
);
export type PointerMoveEvent = PointerFields & {action:'move'; button:0; deltaRows:0};
export type DecodedEvent =
  | {kind:'key'; key:KeyInput}
  | {kind:'paste'; text:string; revision:number}
  | PointerEvent;

export interface EventOptions extends DecoderOptions {
  /** Normal tracking (1000). SGR (1006) also accepts legacy three-byte replies. */
  pointer?: 'none' | 'sgr' | 'legacy';
  bracketedPaste?: boolean;
  /** Maximum UTF-8 bytes of decoded literal text. Default 16 KiB, hard limit 64 KiB. */
  maxPasteBytes?: number;
  onReject?(reason:'pointer' | 'paste' | 'stale' | 'timeout'):void;
}

export function createEventDecoder(emit:(event:DecodedEvent) => void, getLayout:() => Layout,
  options?:EventOptions & {drag?:false}):KeyDecoder;
/** Opt into SGR primary-button motion. The caller still owns terminal mode and capture. */
export function createEventDecoder(emit:(event:DecodedEvent | PointerMoveEvent) => void, getLayout:() => Layout,
  options:EventOptions & {pointer:'sgr'; drag:true}):KeyDecoder;
