import type {GameAssets} from './assets.js';

export type AnimationPose = Record<string,number>;
export type RootMotion = {x:number; y:number; z:number};
export interface AnimationKey {
  readonly ticks:number;
  readonly sprite?:string;
  /** Local angles at the start of this key, in radians. */
  readonly pose?:Readonly<AnimationPose>;
  /** Total local displacement during this key. */
  readonly root?:Partial<RootMotion>;
  /** Fired once upon entering this key, including on loop wraps. */
  readonly event?:string;
}
export interface AnimationClip {
  readonly frames:readonly AnimationKey[];
  readonly loop?:boolean;
  /** Automatic successor for a one-shot. Omit to hold the final frame. */
  readonly next?:string;
  /** Optional G3 asset animation, instead of individual sprite IDs. */
  readonly animation?:string;
  /** Additional markers indexed from tick zero. */
  readonly events?:readonly {readonly tick:number; readonly name:string}[];
}
export type AnimatorState = {
  version:1;
  clip:string;
  tick:number;
  elapsed:number;
  fade:null | {duration:number; pose:AnimationPose; sprite:string | null};
};
export interface AnimationSample {
  clip:string;
  pose:AnimationPose;
  /** Dominant sprite for single-cell or single-image drawing. */
  sprite:string | null;
  sourceSprite:string | null;
  targetSprite:string | null;
  /** Weight of the destination, from 0 to 1. */
  weight:number;
  finished:boolean;
}
export type AnimationEvent = {clip:string; tick:number; name:string};
export interface AnimationStep extends AnimationSample {
  state:AnimatorState;
  root:RootMotion;
  events:AnimationEvent[];
}
export interface Animator {
  start():AnimatorState;
  /** Read the last visible frame. Does not advance or emit any events. */
  sample(state:AnimatorState):AnimationSample;
  /** Apply one optional transition request, then consume 1–4096 simulation ticks. */
  step(state:AnimatorState,options?: {
    clip?:string; ticks?:number; restart?:boolean; fadeTicks?:number;
  }):AnimationStep;
}
export function createAnimator(options:{
  initial:string;
  clips:Readonly<Record<string,AnimationClip>>;
  assets?:Pick<GameAssets,'frame'|'cell'>;
  /** Angles for bones missing from a key. Defaults to zero. */
  rest?:Readonly<AnimationPose>;
  fadeTicks?:number;
}):Animator;
