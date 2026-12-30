import type {Components,EntityId,World,WorldSnapshot} from './world.js';

export interface EntitySpec {
  readonly prefab?: string;
  /** Replace whole components on the base prefab. */
  readonly components?: Components;
  /** Appended after inherited children. */
  readonly children?: readonly EntitySpec[];
}
export interface SceneSpec { readonly entities?: readonly EntitySpec[] }
export interface GameSnapshot {
  version: 1;
  scene: string | null;
  paused: boolean;
  world: WorldSnapshot;
}
export interface Game<Input=unknown> {
  readonly world: World<Input>;
  readonly scene: string | null;
  readonly paused: boolean;
  preload(name: string, load: (name: string)=>SceneSpec | Promise<SceneSpec>): Promise<void>;
  /** Replace transient roots between steps. Persistent roots carry their entire subtree. */
  enter(name: string): void;
  leave(): void;
  spawn(spec: EntitySpec, options?: {parent?: EntityId | null}): EntityId;
  pause(): void;
  resume(): void;
  step(input?: Input): void;
  snapshot(): GameSnapshot;
  restore(save: unknown): void;
}
export function createGame<Input=unknown>(options?: {
  prefabs?: Readonly<Record<string,EntitySpec>>;
  scenes?: Readonly<Record<string,SceneSpec>>;
}): Game<Input>;
