import type {PlatformerAbilities,PlatformerEvent,PlatformerInput,PlatformerOptions,PlatformerState}
  from '../platformer/index.js';
import type {BoxBody,CharacterOptions,Dimensions,PhysicsWorld} from '../physics/index.js';

export type CharacterMotion = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land' | 'dash' | 'slide';
export type LocomotionState = {
  readonly motion: CharacterMotion;
  /** One on entry, including the initial pose. */
  readonly motionTicks: number;
  /** Remaining landing ticks, including this tick. */
  readonly landTicks: number;
  readonly sprint: boolean;
};

export type TileControllerOptions = PlatformerOptions & {
  /** Pixels per tick. Defaults to 1.5 times the walk speed. */
  sprintSpeed?: number;
  /** Landing pose duration. Zero disables the pose, without suppressing contact events. */
  landTicks?: number;
};
export type TileControllerState = LocomotionState & {
  readonly [K in keyof PlatformerState]: K extends 'abilities'
    ? {readonly [A in keyof PlatformerAbilities]: boolean} : PlatformerState[K];
};
export type TileControllerInput = PlatformerInput & {sprint?: boolean};
export interface TileController {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly state: TileControllerState;
  readonly events: readonly PlatformerEvent[];
  step(input?: TileControllerInput): TileControllerState;
  setAbilities(changes: Partial<PlatformerAbilities>): TileControllerState;
  snapshot(): TileControllerState;
  /** Restore against the same map, spawn configuration and movement tuning. */
  restore(save: unknown): TileControllerState;
  reset(): TileControllerState;
}
export function createTileController(options: TileControllerOptions): TileController;

export type PhysicsControllerOptions<D extends Dimensions> = CharacterOptions<D> & {
  /** Metres per second. Defaults to 1.5 times speed. */
  sprintSpeed?: number;
  /** Horizontal acceleration in metres per second squared. */
  acceleration?: number;
  /** Deceleration with released input, in metres per second squared. */
  friction?: number;
  bufferTicks?: number;
  landTicks?: number;
};
export type PhysicsControllerInput = {
  /** Horizontal axes in [-1,1]. Z must be zero in 2D. */
  x?: number; z?: number;
  jump?: boolean; sprint?: boolean;
  /** Horizontal world displacement in metres for one tick. Overrides the axes.
   * The solver owns Y. Z is ignored in 2D. Capped at sprintSpeed. */
  root?: {x:number; y?:number; z?:number};
};
export type PhysicsControllerState = LocomotionState & {
  readonly tick: number;
  readonly x: number; readonly y: number; readonly z: number;
  readonly vx: number; readonly vy: number; readonly vz: number;
  readonly driveX: number; readonly driveZ: number;
  readonly facing: -1 | 1;
  readonly grounded: boolean;
  readonly jumpHeld: boolean;
  readonly buffer: number;
};
export interface PhysicsController<D extends Dimensions> {
  readonly body: BoxBody<D>;
  readonly state: PhysicsControllerState;
  readonly events: readonly ('jump'|'land')[];
  /** Queue all characters before the shared world advances. */
  queue(input?: PhysicsControllerInput): void;
  /** Read the resolved pose after exactly one world step. */
  sync(): PhysicsControllerState;
  /** Retire the character before freeing the host world. */
  free(): void;
}
export function createPhysicsController<D extends Dimensions>(
  world: PhysicsWorld<D>, options: PhysicsControllerOptions<NoInfer<D>>
): PhysicsController<D>;
