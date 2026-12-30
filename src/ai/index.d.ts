export interface Message { role:'system'|'user'|'assistant'; content:string }
export type Provider = (messages:Message[], options:{signal:AbortSignal}) => AsyncIterable<string>;
export interface AI {
  readonly available:boolean;
  stream(messages:Message[], options?:{signal?:AbortSignal}):AsyncIterable<string>;
  complete(messages:Message[], options?:{signal?:AbortSignal}):Promise<string>;
}
export function createAI(options?:{enabled?:boolean; provider?:Provider; timeoutMs?:number}):AI;
