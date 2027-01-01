import type {Identity} from '../services/host.js';
import type {ScreenSnapshot} from '../term/screen.js';
import type {ImageSource} from './vision-image.js';
import type {VisionProvider} from './vision-local.js';

export interface Region {x:number;y:number;width:number;height:number}
export type ScreenSource = {
  kind:'screen';
  frame:ScreenSnapshot & {cursor?:{x:number;y:number;visible:boolean}};
  region:Region;
  redact?:readonly Region[];
  previous?:ScreenSnapshot;
};
export type VisionSource = ScreenSource | {kind:'document';text:string} |
  {kind:'image';image:ImageSource;text?:string};
export interface VisionReview {
  readonly kind:VisionSource['kind'];
  readonly summary:string;
  readonly question:string;
  readonly evidence:readonly {readonly ref:string;readonly text:string;readonly changed?:boolean}[];
  readonly preview?:{readonly cols:number;readonly rows:number;readonly cells:readonly number[];readonly halves:readonly number[]};
}
export interface VisionResult {
  mode:'offline'|'generated'|'fallback';
  answer:string;
  refs:string[];
}
export interface VisionSession {
  readonly signal:AbortSignal;
  readonly available:boolean;
  inspect(source:VisionSource,question?:string):VisionReview;
  explain(review:VisionReview,options?:{
    confirm?:boolean;
    signal?:AbortSignal;
    /** Recheck the exact outbound evidence before sending and after completion. */
    read?:()=>VisionSource;
  }):Promise<VisionResult>;
  discard():void;
}
export function createVision(options:{
  identity:Identity;
  enabled?:boolean;
  provider?:VisionProvider;
  grant?:AbortSignal;
  timeoutMs?:number;
}):VisionSession;
