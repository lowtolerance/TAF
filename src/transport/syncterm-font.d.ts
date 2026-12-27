import type {TerminalSession} from '../session/index.js';

export interface SyncTermFont {
  /** True after the terminal reported the selection, until dispose or disconnect. */
  readonly active:boolean;
  readonly bytes?:number;
  readonly cacheHits?:number;
  readonly slot:number|undefined;
  /** Restore the caller's font. Call before closing the session. */
  dispose():void;
}
/** Host only. Attach before entering the app on an identified SyncTERM connection. */
export function createSyncTermFont(session:TerminalSession, options?:{
  granted?:boolean;
  /** One raw CP437 font per cell height: 2048, 3584 or 4096 bytes. */
  fonts?:Uint8Array|Iterable<Uint8Array>;
  /** Loadable slot from 48 through 255. Default 255. */
  slot?:number;
  /** Try SetFont from the client's persistent cache first. Default false. */
  cache?:boolean;
  timeout?:number;
}):Promise<SyncTermFont>;
