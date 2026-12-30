import type {Dimensions, PhysicsSnapshot, PhysicsDelta} from './index.js';

export interface PhysicsFrame<D extends Dimensions = Dimensions, M = unknown> {
  readonly sequence: number;
  readonly snapshot: PhysicsSnapshot<D>;
  /** Application JSON, copied and frozen on entry. */
  readonly meta: M | null;
}

export type PhysicsPacket<D extends Dimensions = Dimensions, M = unknown> = Readonly<{
  streamId: string; sequence: number; meta: M | null;
} & (
  {kind: 'full'; snapshot: PhysicsSnapshot<D>} |
  {kind: 'delta'; baseSequence: number; delta: PhysicsDelta<D>}
)>;

export interface PhysicsStream<D extends Dimensions = Dimensions, M = unknown> {
  push(snapshot: PhysicsSnapshot<D>, meta?: M | null): PhysicsFrame<D,M>;
  /** Oldest first. Capacity counts captures, independent of physics tick rate. */
  frames(): readonly PhysicsFrame<D,M>[];
  /** Use the peer's last accepted sequence, or omit for a keyframe.
   * Frozen packets can be shared by peers with the same baseline. */
  packet(afterSequence?: number): PhysicsPacket<D,M> | null;
}

export interface PhysicsReplica<D extends Dimensions = Dimensions, M = unknown> {
  /** Returns false without changing current on stale, missing or malformed packets. */
  receive(packet: PhysicsPacket<D,M> | null): boolean;
  readonly current: PhysicsFrame<D,M> | null;
  readonly sequence: number;
}

/** Retain 1 to 4096 snapshots per authoritative stream, default 240. */
export function createPhysicsStream<D extends Dimensions = Dimensions, M = unknown>(options?: {capacity?: number}): PhysicsStream<D,M>;
/** Bind to the first accepted keyframe. Use a new replica to change streams. */
export function createPhysicsReplica<D extends Dimensions = Dimensions, M = unknown>(): PhysicsReplica<D,M>;
