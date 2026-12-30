import bindSolver from './world.js';
export * from './world.js';

// The mixed entry accepts either optional peer. A guarded import tells
// esbuild to keep a missing solver lazy instead of rejecting the whole app.
async function load(dimensions) {
  try {
    return dimensions === 2
      ? await import('@dimforge/rapier2d-compat')
      : await import('@dimforge/rapier3d-compat');
  } catch (cause) {
    throw Error(`Cannot load ${dimensions}D physics. Check @dimforge/rapier${dimensions}d-compat.`, {cause});
  }
}

export const {createPhysicsWorld,createPhysicsFactory} = bindSolver(load);
