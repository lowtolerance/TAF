interface Operation {signal:AbortSignal}
export interface WhisperOptions {
  /** One consented WAV, 16 kHz mono signed 16-bit PCM, at most 30 s. Stop on abort. */
  capture:(options:Operation)=>Promise<Uint8Array>;
  /** Loopback port for /inference. Defaults to 8081. */
  port?:number;
}
export interface LocalSpeechOptions {
  /** Play the supplied PCM WAV until it ends or the signal aborts. */
  play:(wav:Uint8Array,options:Operation)=>Promise<void>;
  model:string;
  voice:string;
  /** Loopback port for /v1/audio/speech. Defaults to 8880. */
  port?:number;
}
export function whisper(options:WhisperOptions):(options:Operation)=>Promise<string>;
export function localSpeech(options:LocalSpeechOptions):(text:string,options:Operation)=>Promise<void>;
