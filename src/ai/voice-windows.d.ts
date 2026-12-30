export interface WindowsVoiceOptions {
  /** Restrict recognition to 1–128 phrases. Defaults to dictation. */
  phrases?:readonly string[];
  /** Supply a WAV (up to 1 MiB) instead of using the desktop microphone. */
  capture?:(options:{signal:AbortSignal})=>Promise<Uint8Array> | Uint8Array;
  /** Receive the WAV instead of using the desktop speaker. */
  play?:(bytes:Uint8Array,options:{signal:AbortSignal})=>Promise<void> | void;
}
export interface WindowsVoice {
  readonly recognize:(options:{signal:AbortSignal})=>Promise<string>;
  readonly speak:(text:string,options:{signal:AbortSignal})=>Promise<void>;
}
/** Local desktop only. Requires Windows PowerShell and installed speech engines. */
export function windowsVoice(options?:WindowsVoiceOptions):WindowsVoice;
