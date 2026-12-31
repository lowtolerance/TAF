export {advertised, probe} from './negotiation.mjs';

export interface Placement {
  readonly id?: number;
  readonly cols?: number;
  readonly rows?: number;
}
export interface EncoderOptions extends Placement {
  /** Enable the bounded block-motion search. Defaults to false. */
  readonly motion?: boolean;
}
export interface FrameOptions {
  /** Force a complete replacement of the receiver's reference. */
  readonly key?: boolean;
  /** Override the encoder's motion setting for one frame. */
  readonly motion?: boolean;
  /** Replace all search candidates for this frame. An empty array sends raw tiles. */
  readonly offsets?: readonly number[] | Int16Array;
}
export interface Candidate {
  readonly wire: string;
  readonly seq: number;
  /** Commit once after ordered enqueue. Throws if reset or another candidate won. */
  commit(): void;
}

export type Plane = Uint8Array | Uint8ClampedArray | ArrayBuffer | readonly number[];

/** Frame an already encoded IDX1 payload as ASCII APC chunks. */
export declare function wrap(payload: Uint8Array | Uint8ClampedArray | ArrayBuffer, placement?: Placement): string;

/** One sender per viewer and image. The input planes are copied by prepare. */
export declare class Encoder {
  constructor(options?: EncoderOptions);
  reset(): void;
  prepare(rgb: Plane, indices: Plane, options?: FrameOptions): Candidate;
}
