export type EntityId = number;
export type ComponentValue = null | boolean | number | string | ComponentValue[] | Components;
export type Components = {[name:string]:ComponentValue};
export interface WorldSnapshot {
  version: 1;
  tick: number;
  nextId: EntityId;
  entities: {id: EntityId; parent: EntityId | null; components: Components}[];
}

export interface World<Input=unknown> {
  readonly size: number;
  readonly tick: number;
  readonly stepping: boolean;
  spawn(components?: Components, options?: {parent?: EntityId | null}): EntityId;
  /** Also destroys all descendants. Returns false for an absent entity. */
  destroy(id: EntityId): boolean;
  parent(id: EntityId): EntityId | null;
  children(id: EntityId): EntityId[];
  reparent(id: EntityId, parent: EntityId | null): void;
  has(id: EntityId, name?: string): boolean;
  /** Live component data. The optional type argument is a caller assertion. */
  get<T extends ComponentValue=ComponentValue>(id: EntityId, name: string): T | undefined;
  set(id: EntityId, name: string, value: ComponentValue): void;
  remove(id: EntityId, name: string): boolean;
  /** Snapshot of matching IDs in ascending order. No names selects all entities. */
  query(...names: string[]): EntityId[];
  /** Lower priorities run first. Returns a function that unregisters this system. */
  system(name: string, run: (world: World<Input>, input: Input | undefined)=>void,
    options?: {priority?: number}): ()=>void;
  step(input?: Input): void;
  snapshot(): WorldSnapshot;
  /** Retains installed systems. Replaces all entity and component references. */
  restore(snapshot: unknown): void;
}

export function createWorld<Input=unknown>(): World<Input>;
