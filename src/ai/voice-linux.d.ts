import type {VoiceBindings} from './voice.js';
export interface LinuxVoiceOptions {
  /** Loopback whisper.cpp server port. Defaults to 8081. */
  port?:number;
  /** Duration of one ALSA capture in seconds. Defaults to 5. */
  seconds?:number;
  capture?:(options:{signal:AbortSignal})=>Promise<Uint8Array>;
  play?:(bytes:Uint8Array,options:{signal:AbortSignal})=>Promise<void> | void;
}
export function linuxVoice(options?:LinuxVoiceOptions):Readonly<Required<VoiceBindings>>;
