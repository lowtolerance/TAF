import type {WorldOptions, PhysicsWorld} from './index.js';
export * from './index.js';

/** Use only the 3D solver. The dimension defaults to 3. */
export function createPhysicsWorld(options?: WorldOptions<3> & {dimensions?: 3}): Promise<PhysicsWorld<3>>;
/** Preload the 3D solver, then create independent worlds synchronously. */
export function createPhysicsFactory(options?: WorldOptions<3> & {dimensions?: 3}): Promise<() => PhysicsWorld<3>>;
