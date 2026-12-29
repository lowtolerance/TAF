import type {CellStyle, Screen} from './screen.js';
import type {PresentationCapabilities} from '../ui/progressive.js';

export interface Lettering {
  /** Inclusive, horizontal or vertical. Intersections inherit the last stroke's style. */
  rule(x0:number,y0:number,x1:number,y1:number,style?:CellStyle): this;
  /** Join adjacent outlines on shared cells, leaving the interior untouched. */
  box(x:number,y:number,w:number,h:number,style?:CellStyle): this;
  /** Align the longest whole-grapheme prefix that fits. Never pad. */
  label(x:number,y:number,width:number,text:string,style?:CellStyle & {align?:'left'|'center'|'right'}): this;
}

/** Create one context per paint. Plain callers get unstyled ASCII borders. Encoding defaults to CP437. */
export function lettering(target:Pick<Screen,'cols'|'rows'|'ch'|'set'>,caps?:PresentationCapabilities):Lettering;
