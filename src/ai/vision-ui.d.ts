import type {ViewNode} from '@lowtolerance/taf/ui';
import type {VisionSession,VisionSource} from './vision.js';
export interface VisionItem {
  label:string;
  read():VisionSource;
}
export function VisionPanel(props:{session:VisionSession;items:readonly VisionItem[]}):ViewNode;
