import type {GeometryProps,ViewNode,TimelinePlaybackOptions} from './node.js';
import type {FrameSequence} from './frames.js';
import type {Tilemap,MapSprite} from './tilemap.js';
import type {TimelineSpec} from './timeline.js';

type GameBounds = Pick<GeometryProps,'x'|'y'|'w'|'h'|'grow'|'hidden'|'minW'|'minH'|'maxW'|'maxH'|'priority'|'shrink'|'center'|'zIndex'>;
export interface GameViewportProps extends GameBounds {
  id:string;
  /** A dedicated tilemap per mounted viewport. */
  map:Tilemap;
  camera?:{x?:number;y?:number};
  sprites?:readonly MapSprite[];
  accessibleLabel:string;
  onPick?(hit:{x:number;y:number;sprite:string|undefined}):void | Promise<void>;
}
export function GameViewport(props:GameViewportProps):ViewNode;
export interface GameHUDProps extends GameBounds {
  stats:readonly {name:string;value:number;max?:number;fg?:number}[];
}
export function GameHUD(props:GameHUDProps):ViewNode;
export interface DialogueBoxProps extends GameBounds {
  speaker:string;
  text:string;
  fg?:number;
}
export function DialogueBox(props:DialogueBoxProps):ViewNode;
export interface CutsceneProps extends GameBounds,TimelinePlaybackOptions {
  id:string;
  sequence:FrameSequence;
  accessibleLabel:string;
  poster?:number;
  revision?:string|number;
  loop?:boolean;
  markers?:TimelineSpec['markers'];
}
export function Cutscene(props:CutsceneProps):ViewNode;
