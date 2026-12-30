export interface PlatformerAbilities {
  dash: boolean;
  wallKick: boolean;
  doubleJump: boolean;
}

/** Supply held controls once per fixed tick. Omitted controls are released. */
export interface PlatformerInput {
  left?: boolean;
  right?: boolean;
  down?: boolean;
  jump?: boolean;
  dash?: boolean;
}

/** Distances in pixels, velocities in pixels per tick, durations in ticks. */
export interface PlatformerTuning {
  speed: number;
  acceleration: number;
  friction: number;
  gravity: number;
  fallSpeed: number;
  jumpSpeed: number;
  jumpCut: number;
  coyoteTicks: number;
  bufferTicks: number;
  dashSpeed: number;
  dashTicks: number;
  dashCooldown: number;
  wallSpeed: number;
  kickSpeed: number;
  kickTicks: number;
  corner: number;
}

export interface PlatformerOptions {
  /** '#' or 1 is solid. '=' or 2 supports descending feet. Everything else is empty. */
  tile(column: number, row: number): unknown;
  /** Square tile size in pixels, default 16. */
  tileSize?: number;
  /** Top-left corner in world pixels, positive Y down. */
  x?: number;
  y?: number;
  /** Full box extents, default 10 by 14 pixels. */
  width?: number;
  height?: number;
  abilities?: Partial<PlatformerAbilities>;
  tuning?: Partial<PlatformerTuning>;
}

export interface PlatformerState {
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
  readonly grounded: boolean;
  readonly oneWay: boolean;
  /** -1 at a left wall, +1 at a right wall, 0 in open space. */
  readonly wall: -1 | 0 | 1;
  readonly coyote: number;
  readonly buffer: number;
  readonly kickTicks: number;
  readonly dashTicks: number;
  readonly dashCooldown: number;
  readonly dashUsed: boolean;
  readonly doubleUsed: boolean;
  readonly jumpHeld: boolean;
  readonly dashHeld: boolean;
  readonly abilities: Readonly<PlatformerAbilities>;
}

export type PlatformerEvent = 'jump' | 'doubleJump' | 'wallKick' | 'dash' | 'drop' | 'land' | 'ceiling';

export interface Platformer {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly tuning: Readonly<PlatformerTuning>;
  readonly state: PlatformerState;
  /** Transitions from the last tick. Cleared on reset and restore. */
  readonly events: readonly PlatformerEvent[];
  step(input?: PlatformerInput): PlatformerState;
  setAbilities(changes: Partial<PlatformerAbilities>): PlatformerState;
  /** Restart at the original spawn with the original abilities. */
  reset(): PlatformerState;
  /** Frozen, JSON-safe state including held controls and movement timers. */
  snapshot(): PlatformerState;
  /** Resume against the same tile map, box and tuning. */
  restore(snapshot: PlatformerState): PlatformerState;
}

/** Independent tile controller. Defaults assume 60 simulation ticks per second. */
export function createPlatformer(options: PlatformerOptions): Platformer;
