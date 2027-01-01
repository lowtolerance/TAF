import type {BoardItem,BoardOptions,BoardSession} from './board.js';
import type {GuideReview,GuideResult} from './guide.js';

export interface AskReview extends GuideReview {
  readonly question:string;
}
export type AskResult=GuideResult;
export interface AskSession {
  readonly board:BoardSession;
  readonly signal:AbortSignal;
  readonly available:boolean;
  prepare(question:string):Promise<AskReview>;
  answer(review:AskReview,options?:{confirm?:boolean;signal?:AbortSignal}):Promise<AskResult>;
  sources(review:AskReview,refs?:readonly string[]):readonly BoardItem[];
  discard():void;
  dispose():void;
}
export function createAsk(options:BoardOptions):AskSession;
