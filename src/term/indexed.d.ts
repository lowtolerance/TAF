import type {TerminalSession} from '../session/index.js';
import type {AdaptiveDisplay, BitmapFrame, GraphicsRequest} from './bitmap.js';

export interface IndexedFrame {
  width:number;
  height:number;
  /** RGB triples in producer display order, already expanded and gamma corrected as needed. */
  palette:Uint8Array;
  indices:Uint8Array;
  pitch?:number;
}
export interface IndexedDisplay {
  present(frame:IndexedFrame | BitmapFrame, description?:string,
    hud?:Parameters<AdaptiveDisplay['present']>[2], compact?:boolean):
    'indexed' | ReturnType<AdaptiveDisplay['present']>;
  /** Retire the current image and require a new key on the next eligible frame. */
  reset():void;
  release():void;
}
/** Host-only surface. Defaults to text. Only auto can select a negotiated native IDX1 frame. */
export function indexedDisplay(session:TerminalSession, options?:{
  request?:GraphicsRequest;
  maxBitmapBytes?:number;
  id?:number;
  motion?:boolean;
}):IndexedDisplay;
