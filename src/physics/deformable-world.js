// Keep the mesh builder and constraint solvers tree-shakeable. Worlds with no
// deformables only register a hook, regardless of which Rapier peer was loaded.
const systems = new WeakMap();
const empty = Object.freeze([]);

export function deformationContext(world) {
  const context = systems.get(world);
  if (!context) throw TypeError('Expected a live physics world');
  return context;
}

export function deformationSystem({api,forced,lookup,tuple}) {
  const active = new Set(), owners = new Map();
  let next = 1;
  systems.set(api,{
    attach(model) {
      active.add(model);
      for (const node of model.mesh.nodes) {
        // Gravity is integrated with the constraint impulses, once per tick.
        // With a fixed pin the two integration schedules give different sag.
        if (node.type==='dynamic') lookup(node).setGravityScale(0,true);
        owners.set(node,model);
      }
      return next++;
    },
    // One force sample must enter both prediction and integration at the
    // same instant. Otherwise Rapier spreads it over CCD/solver substeps
    // while the full opposing constraint impulse acts from the very start.
    takeForce(node) {
      const raw=lookup(node);
      if (!forced.delete(raw)) return null;
      const force=tuple(raw.userForce());
      raw.resetForces(false);
      return force;
    }
  });
  return {
    get meshes() { return active.size ? Object.freeze(Array.from(active,m=>m.mesh)) : empty; },
    beforeStep() { for (const model of active) model.solve(); },
    afterStep() { for (const model of active) model.damage(); },
    onRemove(body) {
      const owner=owners.get(body);
      if (!owner) return;
      owners.delete(body);
      if (owner.remove(body)) active.delete(owner);
    },
    free() {
      systems.delete(api);
      for (const model of active) model.dispose();
      active.clear();
      owners.clear();
    }
  };
}
