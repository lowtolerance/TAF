export interface RadioCue {
  id: string | number;
  /** Approved same-origin HTTP(S) media, stable for this track version. */
  url: string;
  /** Seconds from the start of the track at the instant of calling play. */
  offset?: number;
  loop?: boolean;
}

export interface RadioOptions {
  context: AudioContext;
  destination?: AudioNode;
  /** Defaults to context.decodeAudioData(bytes). */
  decode?(bytes: ArrayBuffer, info: {
    context: AudioContext;
    signal: AbortSignal;
    id: string | number;
    url: string;
  }): AudioBuffer | Promise<AudioBuffer>;
}

export interface RadioReceiver {
  play(cue: RadioCue): Promise<boolean>;
  stop(): void;
  dispose(): void;
  duck(value: boolean): void;
  volume(value: number): void;
  spectrum(bins?: number): number[];
  position(): number;
}

export declare function createRadio(options: RadioOptions): RadioReceiver;
