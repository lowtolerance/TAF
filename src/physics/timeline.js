// A bounded round is reproducible from a versioned recipe and its inputs.
// Rebuilding a fresh solver also restores contact caches and hidden joint state
// that a display snapshot cannot represent.
const positive = n => Number.isSafeInteger(n) && n > 0;
const key = ({player,sequence}) => player + ':' + sequence;
const order = (a,b) => a.player - b.player || a.sequence - b.sequence;
const sameInput = (a,b) => a.tick === b.tick && JSON.stringify(a.input) === JSON.stringify(b.input);
const empty = Object.freeze([]);

function check(condition, field) {
  if (!condition) throw TypeError('Invalid physics timeline ' + field);
}

// Copy only JSON data. The same input in a different object key order must
// acknowledge a prediction without forcing an expensive rewind.
function copyInput(input) {
  let nodes = 256, chars = 4096;
  function copy(value, depth) {
    check(--nodes >= 0 && depth <= 16, 'input size');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      check((chars -= value.length) >= 0, 'input length');
      return value;
    }
    if (Number.isFinite(value)) return value || 0;
    check(typeof value === 'object', 'input value');
    const read = k => copy(Object.getOwnPropertyDescriptor(value,k)?.value, depth+1);
    if (Array.isArray(value)) {
      check(value.length <= nodes, 'input array');
      return Object.freeze(Array.from({length:value.length},(_,i) => read(i)));
    }
    const proto = Object.getPrototypeOf(value);
    check(proto === Object.prototype || proto === null, 'input object');
    const names = Object.keys(value);
    check(names.length <= nodes, 'input object size');
    return Object.freeze(Object.fromEntries(names.sort().map(k => {
      check((chars -= k.length) >= 0, 'input key');
      return [k,read(k)];
    })));
  }
  return copy(input,0);
}

export function createPhysicsTimeline({id, create, step, validate, saved,
  dispose = model => model.world.free(), maxTicks = 1200, maxCommands = 1024}) {
  check(typeof id === 'string' && id.length && id.length <= 128, 'recipe id');
  check(typeof create === 'function' && typeof step === 'function' && typeof dispose === 'function'
    && (validate === undefined || typeof validate === 'function'), 'callbacks');
  check(positive(maxTicks) && maxTicks <= 3600, 'maxTicks');
  check(positive(maxCommands) && maxCommands <= 4096, 'maxCommands');

  const entries = new Map(), pending = new Set();
  let schedule = new Map(), tick = 0, rollbacks = 0, model, dimensions, tickRate;
  let busy = false, closed = false, prepared;

  function command({tick,player,sequence,input}) {
    check(positive(tick) && tick <= maxTicks && positive(player) && positive(sequence), 'command');
    const data = copyInput(input);
    check(!validate || validate(data) === true, 'command input');
    return Object.freeze({tick,player,sequence,input:data});
  }
  function enqueue(queue, cmd) {
    const list = queue.get(cmd.tick) ?? empty;
    queue.set(cmd.tick, Object.freeze([...list,cmd].sort(order)));
  }
  function replace(queue, old, cmd) {
    if (old) queue.set(old.tick,Object.freeze(queue.get(old.tick).filter(c => c !== old)));
    if (cmd.tick !== undefined) enqueue(queue,cmd);
  }
  function run(state, queue, n) {
    const result = step(state, queue.get(n) ?? empty);
    check(!result?.then && state.world.tick === n, 'step (advance the world exactly once)');
  }
  function rebuild(queue, until = tick) {
    const next = create();
    check(next?.world && next.world !== model?.world && next.world !== prepared?.model.world, 'fresh world');
    try {
      const w = next.world;
      check(w.tick === 0 && (w.dimensions === 2 || w.dimensions === 3) && positive(w.tickRate), 'initial world');
      if (dimensions !== undefined) check(dimensions === w.dimensions && tickRate === w.tickRate, 'world settings');
      for (let n=1; n<=until; n++) run(next, queue, n);
      return next;
    } catch (error) {
      dispose(next);
      throw error;
    }
  }

  // Reject malformed or incompatible logs before executing any of their steps.
  if (saved !== undefined) {
    check(saved?.version === 1 && saved.id === id, 'save version or recipe');
    check((saved.dimensions === 2 || saved.dimensions === 3) && positive(saved.tickRate), 'save settings');
    check(Number.isInteger(saved.tick) && saved.tick >= 0 && saved.tick <= maxTicks, 'save tick');
    check(Array.isArray(saved.commands) && Array.isArray(saved.rejected)
      && saved.commands.length + saved.rejected.length <= maxCommands, 'save length');
    ({dimensions,tickRate,tick} = saved);
    for (const value of saved.commands) {
      const cmd = command(value);
      check(!entries.has(key(cmd)), 'duplicate command');
      entries.set(key(cmd),cmd);
      enqueue(schedule,cmd);
    }
    for (const {player,sequence} of saved.rejected) {
      check(positive(player) && positive(sequence), 'rejected command');
      const cancelled = Object.freeze({player,sequence});
      check(!entries.has(key(cancelled)), 'duplicate command');
      entries.set(key(cancelled),cancelled);
    }
  }
  model = rebuild(schedule);
  ({dimensions,tickRate} = model.world);

  // For a long round, replay one correction alongside live play in bounded
  // slices. Both schedules share immutable command arrays until an edit.
  function prepare(value) {
    if (prepared) return false;
    let cmd;
    try { cmd = command(value); } catch { return false; }
    const k = key(cmd), old = entries.get(k);
    if (!pending.has(k) || sameInput(old,cmd)) return false;
    const queue = new Map(schedule);
    replace(queue,old,cmd);
    prepared = {k,cmd,queue,model:rebuild(queue,0)};
    return true;
  }
  function cancel() {
    if (!prepared) return false;
    const candidate = prepared.model;
    prepared = undefined;
    dispose(candidate);
    return true;
  }
  function catchUp(budget) {
    check(positive(budget) && budget <= 3600, 'catch-up budget');
    if (!prepared) return false;
    const {model:next,queue} = prepared;
    const end = Math.min(tick,next.world.tick+budget);
    try {
      for (let n=next.world.tick+1; n<=end; n++) run(next,queue,n);
      return end === tick;
    } catch (error) {
      cancel();
      throw error;
    }
  }

  // Only predictions can be replaced. A confirmed command or a rejection is
  // final for its (player, sequence), even if a duplicate arrives after loading.
  function accept(value, action) {
    let cmd;
    if (action === 'reject') {
      if (!positive(value.player) || !positive(value.sequence)) return false;
      cmd = Object.freeze(value);
    } else {
      try { cmd = command(value); } catch { return false; }
    }
    const k = key(cmd), old = entries.get(k);
    if (old ? !pending.has(k) : entries.size >= maxCommands) return false;
    if (action === 'predict' && (old || cmd.tick <= tick)) return false;
    if (action === 'reject' && !old) return false;
    if (old && sameInput(old,cmd)) {
      if (prepared?.k === k) cancel();
      pending.delete(k);
      return true;
    }

    // Build corrections off to the side. If replay fails, the current world,
    // command log and outstanding predictions must remain usable together.
    const rewind = old?.tick <= tick || cmd.tick <= tick;
    const previous = model;
    if (rewind) {
      if (prepared?.k === k && sameInput(prepared.cmd,cmd) && prepared.model.world.tick === tick) {
        model = prepared.model;
        schedule = prepared.queue;
        prepared = undefined;
      } else {
        const queue = new Map(schedule);
        replace(queue,old,cmd);
        model = rebuild(queue);
        schedule = queue;
        cancel();
      }
    } else {
      replace(schedule,old,cmd);
      // Keep unrelated future decisions on both branches. A decision for
      // the prepared ID itself has already settled before its first step.
      if (prepared?.k === k) cancel();
      else if (prepared) replace(prepared.queue,old,cmd);
    }
    entries.set(k,cmd);
    if (action === 'predict') pending.add(k);
    else pending.delete(k);
    if (rewind) {
      rollbacks++;
      dispose(previous);
    }
    return true;
  }

  function save() {
    const commands = [], rejected = [];
    for (const [k,cmd] of entries) {
      if (pending.has(k)) continue;
      if (cmd.tick === undefined) rejected.push(cmd);
      else commands.push(cmd);
    }
    commands.sort((a,b) => a.tick-b.tick || order(a,b));
    rejected.sort(order);
    return Object.freeze({version:1,id,dimensions,tickRate,tick,
      commands:Object.freeze(commands),rejected:Object.freeze(rejected)});
  }

  function close() {
    closed = true;
    pending.clear();
    schedule.clear();
    entries.clear();
    try { cancel(); } finally { dispose(model); }
  }
  function exclusive(fn) {
    if (closed) throw Error('Physics timeline has been freed');
    if (busy) throw Error('Cannot re-enter a physics timeline');
    busy = true;
    try { return fn(); } finally { busy = false; }
  }
  return Object.freeze({
    get model() {
      if (closed) throw Error('Physics timeline has been freed');
      return model;
    },
    get tick() { return tick; },
    get pending() { return pending.size; },
    get rollbacks() { return rollbacks; },
    get preparing() { return !!prepared; },
    prepare(cmd) { return exclusive(() => prepare(cmd)); },
    catchUp(budget) { return exclusive(() => catchUp(budget)); },
    cancelPreparation() { return exclusive(cancel); },
    predict(cmd) { return exclusive(() => accept(cmd,'predict')); },
    confirm(cmd) { return exclusive(() => accept(cmd,'confirm')); },
    reject(player,sequence) { return exclusive(() => accept({player,sequence},'reject')); },
    advance() {
      return exclusive(() => {
        if (tick >= maxTicks) return false;
        try { run(model,schedule,tick+1); }
        catch (error) {
          // A throwing game callback may have partially changed the live world.
          close();
          throw error;
        }
        tick++;
        return true;
      });
    },
    save() { return exclusive(save); },
    free() {
      if (!closed) exclusive(close);
    }
  });
}
