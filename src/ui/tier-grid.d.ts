import type {PresentationCapabilities,PresentationMode,PresentationTier} from './progressive.js';

export interface TierPane {
  tier:PresentationTier;
  x:number;
  y:number;
  w:number;
  h:number;
}
/** Equal-sized panes for one camera and tick. The heading row at y-1
 * is reserved for each pane. Returns [] when a comparison cannot fit.
 * Use live host capabilities on every render. Only web grants allow
 * inline pixels. A pane never grants permission to a transport. */
export function tierGrid(caps:PresentationCapabilities & {readonly graphicsMode?:PresentationMode},
  bounds:{x?:number;y?:number;w:number;h:number;minWidth?:number;minHeight?:number}):TierPane[];
