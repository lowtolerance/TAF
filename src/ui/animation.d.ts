import type {FrameSequence} from './frames.js';
import type {FocusScopeProps} from './focus.js';
import type {SurfaceProps, TimelineProps, ViewNode} from './node.js';
import type {TimelineComposition} from './timeline.js';
import type {MotionController} from './view.js';

export interface AnimateProps extends Omit<TimelineProps,'spec'>, Omit<TimelineComposition,'children'> {
  steps: TimelineComposition['children'];
}
export function Animate(props: AnimateProps): ViewNode;
export interface SpriteProps extends Omit<SurfaceProps,'frame'|'frames'> {
  id:string;
  sequence:FrameSequence;
  /** Zero-based still for stateless, reduced and plain rendering. */
  still?:number;
  /** Set false to use an enclosing timeline's frame track. */
  autoplay?:boolean;
  loop?:boolean;
  /** Defaults to sprite: followed by the surface id. */
  timelineId?:string;
  revision?:string | number;
}
export function Sprite(props: SpriteProps): ViewNode;
export interface TimelineControlsProps extends Omit<FocusScopeProps,'as'|'arrows'|'children'> {
  motion:MotionController;
  timeline:string;
  labels?:Partial<Record<'back'|'play'|'pause'|'next',string>>;
}
export function TimelineControls(props: TimelineControlsProps): ViewNode;
