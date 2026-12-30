import bindSolver from './world.js';
export * from './world.js';

export const {createPhysicsWorld,createPhysicsFactory} = bindSolver(
  () => import('@dimforge/rapier3d-compat'), 3);
