import type {ViewNode} from '@lowtolerance/taf/ui';
import type {VisionSession,VisionSource} from './vision.js';
export interface VisionItem {
  label:string;
  /** Repeatable, access-checked read for inspection and both sides of a model call. */
  read():VisionSource;
}
export function VisionPanel(props:{session:VisionSession;items:readonly VisionItem[]}):ViewNode;
