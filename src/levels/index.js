// A move names an input and a length of time to hold it. Only trusted game
// code constructs the input. Saved routes contain no executable state.
const count=(n,max)=>Number.isSafeInteger(n) && n>0 && n<=max;
function setup(level) {
  if (!level || typeof level.id!=='string' || !level.id.length || level.id.length>128 ||
      !['create','goal','key'].every(k=>typeof level[k]==='function') ||
      !Array.isArray(level.moves) || !count(level.moves.length,64))
    throw TypeError('Expected a named level, simulator, goal, state key and 1 to 64 moves');
  const byName=new Map();
  for (const move of level.moves) {
    if (typeof move?.name!=='string' || !/^[a-z0-9_-]{1,48}$/i.test(move.name) ||
        byName.has(move.name) || !count(move.ticks,240)) throw TypeError('Invalid or duplicate level move');
    byName.set(move.name,move);
  }
  return byName;
}
const seedOK=n=>Number.isSafeInteger(n) && n>=0 && n<=0xffffffff;
const won=(level,state)=>!level.failed?.(state) && level.goal(state)===true;

// Replay every tick from spawn in a new game. Never restore search snapshots
// during verification. Never trust a route to supply its own key bindings.
export function replayRoute(level,route) {
  const moves=setup(level);
  if (!route || route.version!==1 || route.level!==level.id || !seedOK(route.seed) ||
      !Array.isArray(route.steps) || route.steps.length>4096 || !Number.isInteger(route.ticks) ||
      route.ticks<0 || route.ticks>60000) throw TypeError('Invalid route version, level or budget');
  let ticks=0;
  for (const step of route.steps) {
    const move=moves.get(step?.move);
    if (!move || !count(step.ticks,move.ticks) || (ticks+=step.ticks)>route.ticks)
      throw TypeError('Invalid route step');
  }
  if (ticks!==route.ticks) throw TypeError('Route tick count mismatch');
  const game=level.create(route.seed);
  try {
    let tick=0;
    for (const step of route.steps) {
      const move=moves.get(step.move);
      for (let i=0;i<step.ticks;i++) {
        if (level.failed?.(game.state) || level.goal(game.state)) return {verified:false,tick};
        game.step(move.input);
        tick++;
      }
    }
    return {verified:won(level,game.state),tick};
  } finally { game.free?.(); }
}

function routeTo(level,seed,node) {
  const steps=[];
  for (let n=node;n.parent;n=n.parent) steps.push({move:n.move.name,ticks:n.tick-n.parent.tick});
  return {version:1,level:level.id,seed,ticks:node.tick,steps:steps.reverse()};
}

/** Bounded beam search. A miss is inconclusive, including with a coarse key or score. */
export function solveLevel(level,{seed=0,maxTicks=600,maxSteps=30000,width=32,signal}={}) {
  setup(level);
  if (!seedOK(seed) || !count(maxTicks,4096) || !count(maxSteps,1000000) || !count(width,256))
    throw RangeError('Invalid seed, route length, simulation budget or beam width');
  signal?.throwIfAborted();
  const game=level.create(seed);
  let simulated=0;
  const finish=node=>{
    const route=routeTo(level,seed,node);
    if (!replayRoute(level,route).verified) throw Error('Winning route diverged on fresh replay');
    return {status:'solved',simulated,route};
  };
  try {
    const first={tick:0,snapshot:game.snapshot()};
    if (won(level,game.state)) return finish(first);
    if (level.failed?.(game.state)) return {status:'unresolved',simulated};
    let beam=[first];
    const seen=new Map([[level.key(game.state),0]]);
    while (beam.length && simulated<maxSteps) {
      const next=new Map();
      for (const parent of beam) for (const move of level.moves) {
        signal?.throwIfAborted();
        game.restore(parent.snapshot);
        for (let k=1;k<=move.ticks;k++) {
          if (simulated>=maxSteps) return {status:'unresolved',simulated};
          game.step(move.input);
          simulated++;
          signal?.throwIfAborted();
          const state=game.state, tick=parent.tick+k;
          if (level.failed?.(state)) break;
          if (level.goal(state)) return finish({parent,move,tick});
          if (tick===maxTicks) break;
          if (k!==move.ticks) continue;
          const key=level.key(state);
          if ((seen.get(key)??Infinity)<=tick || (next.get(key)?.tick??Infinity)<=tick) break;
          const score=level.score?.(state)??0;
          if (!Number.isFinite(score)) throw TypeError('Expected a finite progress score');
          next.set(key,{parent,move,tick,score,key,snapshot:game.snapshot()});
        }
      }
      beam=[...next.values()].sort((a,b)=>b.score-a.score || a.tick-b.tick).slice(0,width);
      // Only retained states are marked explored. A promising state pruned
      // from this beam may be reached again when its neighbors are weaker.
      for (const node of beam) seen.set(node.key,node.tick);
    }
    return {status:'unresolved',simulated};
  } finally { game.free?.(); }
}
