import bindSolver from './world.js';
export * from './world.js';

export const {createPhysicsWorld,createPhysicsFactory} = bindSolver(
  () => import('@dimforge/rapier2d-compat'), 2);
