import type {Message} from './index.js';

/** The host supplies a reviewed, freshly encoded PNG only for a visual turn. */
export type VisionProvider = (messages:Message[],options:{
  signal:AbortSignal;
  image?:Uint8Array;
})=>AsyncIterable<string>;

export function ollamaVision(options:{model:string;port?:number}):VisionProvider;
export function llamaCppVision(options:{model:string;port?:number}):VisionProvider;
