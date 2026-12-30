import type {Identity} from '../services/host.js';
import type {VisionReview,VisionResult} from './vision.js';
import type {VisionProvider} from './vision-local.js';

export type BoardKind = 'post'|'app'|'file'|'event'|'help';
export interface BoardItem {
  readonly id:string;
  readonly kind:BoardKind;
  readonly title:string;
  readonly summary:string;
  readonly priority?:number;
}
export interface BoardOptions {
  identity:Identity;
  items:readonly BoardItem[];
  authorize:(id:string,identity:Identity)=>boolean;
  enabled?:boolean;
  provider?:VisionProvider;
  grant?:AbortSignal;
  timeoutMs?:number;
}
export interface BoardSession {
  readonly signal:AbortSignal;
  readonly available:boolean;
  search(query?:string):Promise<readonly BoardItem[]>;
  read(id:string):BoardItem|null;
  inspect(id:string):VisionReview;
  explain(review:VisionReview,options?:{confirm?:boolean;signal?:AbortSignal}):Promise<VisionResult>;
  discard():void;
  dispose():void;
}
export function createBoard(options:BoardOptions):BoardSession;
