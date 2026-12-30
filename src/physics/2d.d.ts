import type {WorldOptions, PhysicsWorld} from './index.js';
export * from './index.js';

/** Use only the 2D solver. The dimension defaults to 2. */
export function createPhysicsWorld(options?: WorldOptions<2> & {dimensions?: 2}): Promise<PhysicsWorld<2>>;
/** Preload the 2D solver, then create independent worlds synchronously. */
export function createPhysicsFactory(options?: WorldOptions<2> & {dimensions?: 2}): Promise<() => PhysicsWorld<2>>;
