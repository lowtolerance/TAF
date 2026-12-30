import type {Identity} from '../services/host.js';
export interface VoiceBindings {
  recognize?:(options:{signal:AbortSignal})=>Promise<string>;
  speak?:(text:string,options:{signal:AbortSignal})=>Promise<void>;
}
export type VoiceOptions = VoiceBindings & {
  timeoutMs?:number;
  grant?:AbortSignal;
} & ({enabled:true;identity:Identity}|{enabled?:false;identity?:Identity});
export interface Voice {
  readonly signal:AbortSignal;
  readonly access:AbortSignal;
  readonly canListen:boolean;
  readonly canSpeak:boolean;
  listen(options?:{signal?:AbortSignal}):Promise<string>;
  speak(text:string,options?:{signal?:AbortSignal}):Promise<void>;
}
export function createVoice(options?:VoiceOptions):Voice;
