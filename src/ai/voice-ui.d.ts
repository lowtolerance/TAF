import type {AI,Message} from './index.js';
import type {Voice} from './voice.js';
import type {ViewNode} from '@lowtolerance/taf/ui';
export type TextReply = (messages:Message[],options:{signal:AbortSignal})=>string|Promise<string>;
export function VoiceAssistant(props:{
  voice?:Voice;
  ai?:AI;
  reply?:TextReply;
  speaker?:string;
}):ViewNode;
