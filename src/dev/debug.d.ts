import type { TerminalSession } from '../session/index.js';

export type DebugKind = 'input'|'route'|'frame'|'effect'|'session'|'step'|'audio'|'event'|'subscription'|'log'|'fault';
export interface DebugEvent {
  seq:number; step:number; frame:number; kind:DebugKind; atMs:number;
  phase?:string; input?:string; node?:string; component?:number; focus?:number;
  prevented?:boolean; stopped?:boolean; name?:string; durationMs?:number;
  changedCells?:number; depth?:number; value?:number;
  /** Last completed simulation tick when this frame was drawn. */
  tick?:number;
}
export interface DebugComponent {
  index:number; name:string; x?:number; y?:number; w?:number; h?:number;
  props?:Record<string,number|boolean>; state?:Record<string,number|boolean>;
}
export interface DebugReport {
  schema:1; generation:number; step:number; frames:number; dropped:number; closed:boolean;
  elapsedMs:number; heapBytes:number; depth:number; focus:number; focusCount:number;
  effects:number; subscriptions:number; components:DebugComponent[]; events:DebugEvent[];
  frame:{simulation?:{tick:number;dropped:number;pending:number;rejected:number;paused:boolean};durationMs:number; budgetMs:number; overBudget:boolean; changedCells:number;
    cols:number; rows:number; maxMs:number; misses:number; coalesced:number; yields:number};
  transport:{bytes:number; cells:number; bytesPerSecond:number; cellsPerSecond:number;
    queueDepth:number; queueHighWater:number; blockedWrites:number;
    deferredFlushes:number; overflows:number};
  motion:{timelines:number; playing:number; skippedFrames:number; voicesStarted:number; voicesDropped:number};
}
export interface DebugRecorder {
  /** Tag subsequent events with a replay or test boundary. */
  step(index:number):void;
  settle():void;
  /** Static uppercase codes only. Never pass user data, secrets or identifiers. */
  log(level:'info'|'warn'|'error',code:string,value?:number):void;
  /** Return detached metadata ordered by sequence. No frame text or event payloads. */
  snapshot():DebugReport;
  /** Detach the observer without closing the caller. Idempotent. */
  close():void;
}
/** Attach before runApp on a trusted synthetic session. Capacity defaults to 64 (maximum 256). */
export function debugSession(session:TerminalSession,options?:{
  generation?:number; capacity?:number; budgetMs?:number;
}):DebugRecorder;
export function formatDebug(report:DebugReport):string;
