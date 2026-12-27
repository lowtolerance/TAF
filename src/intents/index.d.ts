import type {Json} from '../services/settings.js';
import type {Destination,Navigation} from '../ui/routes.js';
import type {DocumentTicket,SharedDocument,ExchangeOptions} from './exchange.js';
export type {DocumentRevision,DocumentTicket,SharedDocument,ExchangeOptions,ExchangeScope} from './exchange.js';

export interface IntentAddress {
  readonly app:string;
  readonly action:string;
  readonly version:number;
}
export interface IntentDescriptor extends IntentAddress {
  readonly accepts:readonly string[];
  readonly label:string;
  readonly requiresDocument:boolean;
}
export interface IntentContract<I extends Json=Json,O extends Json=Json> extends IntentAddress {
  readonly requiresDocument:boolean;
  readonly input:(value:Json)=>value is I;
  readonly output:(value:Json)=>value is O;
  readonly accepts:readonly string[];
}
export function defineIntent<I extends Json,O extends Json>(
  options:Omit<IntentContract<I,O>,'accepts'|'requiresDocument'> & {
    readonly accepts?:readonly string[];
    readonly requiresDocument?:boolean;
  }
):IntentContract<I,O>;

export interface IntentDecision {
  readonly tenant:string;
  readonly user:string;
  readonly source:string;
  readonly sourcePublisher:string;
  readonly sourceDigest:string;
  readonly target:string;
  readonly targetPublisher:string;
  readonly targetDigest:string;
  readonly action:string;
  readonly version:number;
  readonly operation:'discover'|'send'|'receive'|'reply'|'share'|'read';
}
export interface IntentRoute {
  readonly name:string;
  readonly path:string;
  /** Optional exact public HTTPS alias for a static route. No parameters or query. */
  readonly publicURL?:string;
  readonly intent:IntentContract;
  readonly input:(destination:Destination)=>Json;
}
export interface IntentOptions {
  readonly contracts:readonly IntentContract[];
  /** Synchronous, explicit opt-in per caller, direction and action. */
  authorize(decision:IntentDecision):boolean;
  /** Optional per-item policy, rechecked on delivery, use, refresh and reply. */
  authorizeInput?(decision:IntentDecision,input:Json):boolean;
  readonly routes?:readonly IntentRoute[];
  readonly exchange?:ExchangeOptions;
  /** Maximum simultaneously nested app invocations including the source. Default 4. */
  readonly maxDepth?:number;
}
export interface IntentRequest<I extends Json> {
  readonly source:string;
  readonly input:I;
  readonly document?:SharedDocument;
}
export interface IntentPort {
  readonly navigation:Omit<Navigation,'register'>;
  readonly incoming:IntentAddress|null;
  discover():readonly IntentDescriptor[];
  invoke<I extends Json,O extends Json>(contract:IntentContract<I,O>,input:NoInfer<I>,ticket?:DocumentTicket):Promise<O>;
  /** Await one signed document child, recheck the handoff and release the ticket. */
  present<O extends Json>(contract:IntentContract<null,O>,ref:string):Promise<O>;
  /** Resolve only an exact host alias through authorized navigation. No network IO. */
  openURL(url:string):Promise<boolean>;
  share(contract:IntentContract,ref:string):DocumentTicket;
  receive<I extends Json>(contract:IntentContract<I>):IntentRequest<I>;
}
/** Only available inside the signed app's own view with the intents grant. */
export function intentsFor(ui:{readonly signal:AbortSignal}):IntentPort;

export type IntentStatus = 'opened'|'cancelled';
/** Open one lowercase item slug. */
export function openItem(app:string):IntentContract<string,IntentStatus>;
/** Open a read-only document or asset. A matching live ticket is mandatory. */
export function viewDocument(app:string,accepts:readonly string[],version?:number):IntentContract<null,IntentStatus>;
/** Offer a caller-selected host clipboard revision. Never reads the system clipboard. */
export function pasteClipboard(app:string,accepts:readonly string[],version?:number):IntentContract<null,IntentStatus>;
