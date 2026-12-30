/** Original mono PCM. Floats are normalized to -1…1. */
export interface ComposerSample {
  readonly data: Float32Array | Int16Array;
  readonly rate: number;
  /** Pitch at which the sample plays at the supplied rate. Defaults to C4. */
  readonly root?: string;
  /** Repeat the whole sample while held. Defaults to false. */
  readonly loop?: boolean;
}

export type ComposerWave = 'sine'|'triangle'|'square'|'saw';
export type ComposerPart = {
  /** Unique printable ASCII name up to 22 characters. */
  readonly id: string;
  /** Space-separated notes C0…B7. A dot holds, a dash releases. */
  readonly notes: string;
  /** XM rows per token from 1 to 256. Defaults to one. */
  readonly step?: number;
  /** From 0 to 64. Defaults to 32. */
  readonly volume?: number;
  /** From 0 (left) to 255 (right). Defaults to 128. */
  readonly pan?: number;
} & ({readonly wave?: ComposerWave; readonly sample?: never} |
     {readonly wave?: never; readonly sample: ComposerSample});

export interface ComposerScore {
  /** Printable ASCII text up to 20 characters. Defaults to TAF. */
  readonly title?: string;
  /** Integer from 32 to 255. Defaults to 125. */
  readonly bpm?: number;
  /** Ticks per row from 1 to 31. Defaults to 6. */
  readonly speed?: number;
  /** One to 32 monophonic parts. */
  readonly parts: readonly ComposerPart[];
}

export interface Arrangement {
  /** Keep only the named parts. By default all parts play. */
  readonly include?: readonly string[];
  /** Mute the named parts after applying include. */
  readonly exclude?: readonly string[];
  /** Allow only these pitch classes across octaves. An empty list mutes all notes. */
  readonly pitches?: readonly string[];
}

/** Compile a self-contained XM 1.04 module for defineBank. */
export function composeXM(score: ComposerScore, arrangement?: Arrangement): Uint8Array;
/** Compile up to 64 aligned arrangements keyed by sound bank ID. */
export function composeVariants<Id extends string>(score: ComposerScore, arrangements: Readonly<Record<Id, Arrangement>>): Record<Id, Uint8Array>;
