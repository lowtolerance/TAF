import type {AIMemory} from './memory.js';
export interface Message { role:'system'|'user'|'assistant'; content:string }
export type Provider = (messages:Message[], options:{signal:AbortSignal}) => AsyncIterable<string>;
export interface AI {
  readonly memory?:AIMemory;
  readonly available:boolean;
  stream(messages:Message[], options?:{signal?:AbortSignal}):AsyncIterable<string>;
  complete(messages:Message[], options?:{signal?:AbortSignal}):Promise<string>;
}
export function createAI(options?:{enabled?:boolean; provider?:Provider; memory?:AIMemory; timeoutMs?:number}):AI;
