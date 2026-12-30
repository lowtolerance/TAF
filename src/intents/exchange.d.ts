import type {Json} from '../services/settings.js';

/** Positive safe integer or lowercase hyphenated UUID. Compare for exact equality only. */
export type DocumentRevision = number|string;

export interface ExchangeScope {
  readonly tenant:string;
  readonly user:string;
  readonly source:string;
  readonly target:string;
  /** The host binds both fields to the exact registered exchange. */
  readonly action?:string;
  readonly version?:number;
  /** Lifetime of the source application invocation. */
  readonly signal:AbortSignal;
}

export interface ExchangeOptions {
  /** Check host ACLs on every call. Return a stable JSON representation for each revision. */
  readonly read:(scope:ExchangeScope,ref:string)=>{readonly revision:DocumentRevision;readonly type:string;readonly data:Json}|undefined;
  /** Lifetime from issue, in milliseconds. Default 60000, maximum 3600000. */
  readonly ttlMs?:number;
  /** UTF-8 bytes of serialized JSON per document. Default 16384, maximum 1048576. */
  readonly maxBytes?:number;
  /** Outstanding documents per source invocation. Default 16, maximum 256. */
  readonly maxHandles?:number;
}

export interface DocumentTicket {
  readonly type:string;
  readonly revision:DocumentRevision;
  /** Invalidate both the ticket and any recipient's read handle. */
  readonly revoke:()=>void;
}

export interface SharedDocument {
  readonly type:string;
  readonly revision:DocumentRevision;
  /** Return a detached copy after checking both applications and the pinned revision. */
  readonly read:()=>Json;
}

export function validMediaType(value:unknown):value is string;
export function createExchange(options:ExchangeOptions):{
  issue(scope:ExchangeScope,ref:string):DocumentTicket;
  redeem(ticket:DocumentTicket,scope:ExchangeScope,accepts:readonly string[],guard:()=>void):SharedDocument;
};
