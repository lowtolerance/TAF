import type {BoardItem,BoardOptions,BoardSession} from './board.js';

export interface GuideReview {
  readonly summary:string;
  readonly evidence:readonly {readonly ref:string;readonly text:string}[];
}
export interface GuideResult {
  readonly mode:'generated'|'offline'|'fallback';
  readonly answer:string;
  readonly refs:readonly string[];
}
export interface GuideSession {
  readonly board:BoardSession;
  readonly signal:AbortSignal;
  readonly available:boolean;
  review(ids:readonly string[]):GuideReview;
  explain(review:GuideReview,options?:{confirm?:boolean;signal?:AbortSignal}):Promise<GuideResult>;
  sources(review:GuideReview,refs?:readonly string[]):readonly BoardItem[];
  discard():void;
  dispose():void;
}
export function createGuide(options:BoardOptions):GuideSession;
