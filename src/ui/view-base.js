import { actionMap, report } from './actions.js';
import { inspectGeometry } from './responsive.js';
import { componentRuntime } from './components.js';
import { presentation, activeMotion } from '../session/presentation.js';
import { createElement as h } from './node.js';
import { charWidth, strWidth } from '../term/width.js';
import { bindForm, formKey } from './form.js';
import { arrowTarget, bindGroup, groupEntry } from './focus-group.js';
import { layout } from './layout.js';
import { parentInScope, pointerRouter, scopeFrame, scroll } from './pointer.js';
import { describeView } from './semantics.js';
import { viewMotion } from './motion.js';
import { paint } from './draw.js';
import { initWidget, widgetKey } from './widgets.js';
import { exclusiveBitmap, visibleBitmaps } from '../session/bitmap-markers.js';
import { visibleDrawings } from '../term/drawing.js';
import { literal } from './literal.js';
import { createTheme } from './theme.js';

// Event paths are fixed for the lifetime of one key, even across an awaited
// handler. A child application can own the session while the parent is idle.
async function route(target, key, trace) {
  const path = [];
  for (let node = target; node; node = parentInScope(node)) path.push(node);
  let stopped = false, prevented = false;
  const event = {
    type:'key', key, target:target?.id,
    get defaultPrevented() { return prevented; },
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
  };
  // Walk the same snapshot in both directions without a reversed copy.
  for (let i = path.length - 1; i >= 0 && !stopped; i--) {
    const handler = path[i].props.onKeyCapture;
    if (handler) {
      event.currentTarget = path[i].id;
      trace?.('capture',path[i]);
      const before = prevented;
      await handler(event);
      if (trace && (stopped || before !== prevented)) trace('prevent',path[i],{prevented,stopped});
    }
  }
  for (let i = 0; i < path.length && !stopped; i++) {
    const handler = path[i].props.onKey;
    if (handler) {
      event.currentTarget = path[i].id;
      trace?.('bubble',path[i]);
      const before = prevented;
      await handler(event);
      if (trace && (stopped || before !== prevented)) trace('prevent',path[i],{prevented,stopped});
    }
  }
  return {event, stopped};
}

function notify(node, type, related) {
  if (!node) return;
  const handler = type === 'focus' ? node.props.onFocus : node.props.onBlur;
  const result = handler?.({type, target:node.id, relatedTarget:related?.id});
  if (typeof result?.then === 'function') {
    Promise.resolve(result).catch(() => {});
    throw new TypeError('Focus notifications must be synchronous');
  }
}

/** One controller per mounted tree. No global focus, event listeners or readers. */
export function createView(options = {}) {
  return buildView(options).controller;
}

function buildView({initialFocus, onKey, onResize, onInvalidate, onInspect, onSemantics, theme, pointer = false,
  now = () => performance.now(), motion:settings, resetActions}, clock, wake, output, handoff, debug) {
  const motion = viewMotion(settings, clock ?? {time:now,remaining:()=>0}, wake, output);
  const palette = createTheme(theme);
  const components = componentRuntime(wake ?? onInvalidate, handoff?.resume?.tree, output?.debug);
  const trace = debug?.route;
  let drawing = false, disposed = false;
  let mounted = new Map(), order = [], active, root;
  let changing = false, dispatching = false;
  let preferred = initialFocus, preferredGroup, modal, hiddenFocus;
  const router = pointer === true ? pointerRouter(trace) : undefined;
  if (handoff) {
    handoff.busy = () => router?.pressed || motion.transitioning;
    handoff.capture = () => handoff.save?.(components.tree, mounted, mounted.get(hiddenFocus) ?? active);
  }
  let savedFocus = new Map();
  let image, images, drawings;
  let marquees, deadline = Infinity;
  const pause = 1000, interval = 150;

  function nextUpdateIn() {
    const delay = motion.nextUpdateIn();
    if (motion.api.mode !== 'full' || !Number.isFinite(deadline)) return delay;
    return Math.min(delay ?? Infinity, Math.max(1, Math.ceil(deadline - now())));
  }

  function change(next,automatic=false) {
    if (!automatic) hiddenFocus = undefined;
    if (changing) throw new Error('Recursive focus change');
    const previous = active;
    active = next;
    if (next) {
      preferred = next.id;
      preferredGroup = next.focusGroup?.id;
      for (let group = next.focusGroup; group; group = group.parent) group.last = next.id;
    }
    if (previous?.id === next?.id && previous?.type === next?.type) return;
    router?.cancel();
    resetActions?.();
    changing = true;
    try {
      if (trace && !drawing && previous) trace('blur',previous,{focus:order.indexOf(previous)});
      notify(previous, 'blur', next);
      if (trace && !drawing && next) trace('focus',next,{focus:order.indexOf(next)});
      notify(next, 'focus', previous);
    } finally { changing = false; }
  }

  function destination(id) {
    const node = mounted.get(id);
    return node?.stop ? node : groupEntry(node);
  }

  function focus(id) {
    const next = destination(id);
    if (!next) return false;
    change(next);
    return true;
  }

  function move(step) {
    if (!order.length) return false;
    change(order[(order.indexOf(active) + step + order.length) % order.length]);
    return true;
  }

  function draw(screen, tree, bounds = {}) {
    if (disposed) throw Error('View is disposed');
    if (dispatching || changing || drawing) throw new Error('Finish the current event before drawing');
    drawing = true;
    const draft = components.begin();
    const previous = {mounted,order,active,root,preferred,preferredGroup,modal,savedFocus,hiddenFocus};
    let painted = false;
    try {
      debug?.begin(draft);
      mount(screen,tree,bounds,draft);
      painted = true;
      components.commit(draft);
      debug?.commit(draft,mounted,active,order,motion);
      output?.onInspect?.(inspect(),motion);
      onInspect?.(inspect());
      if (onSemantics || output?.onSemantics) {
        const items = describeView(mounted.values(),modal,active,true);
        output?.onSemantics?.(items);
        onSemantics?.(items);
      }
    } catch (error) {
      // A rejected tree must never receive the next Enter or Tab event.
      if (!painted) {
        ({mounted,order,active,root,preferred,preferredGroup,modal,savedFocus,hiddenFocus} = previous);
        components.discard(draft);
      }
      router?.dispose();
      throw error;
    } finally { drawing = false; }
  }

  function mount(screen, tree, bounds, draft) {
    const declarations = [];
    const client = {
      pointer:!!pointer && (!output || !!output.mouse),
      drag:!!pointer && !!output?.mouse && !!output.dragCapable,
      plain:!!output?.plain,
      color:output?.color,
      reducedMotion:!!output?.reduced || motion.api.mode !== 'full',
      keyPhases:!!output?.keyPhases,
      constrained:['strained','slow','blocked'].includes(output?.quality?.()),
    };
    const frame = layout(screen, tree, bounds, declarations, draft, output?.encoding, client);
    const next = new Map(), stops = [];
    const scope = scopeFrame(frame.paintNodes ?? frame.nodes);
    for (const node of frame.nodes) {
      const {props, area} = node;
      const form = node.scope === node ? undefined : node.parent?.form;
      const fieldId = form && props.name && node.type !== 'formError'
        ? '@field:' + JSON.stringify([form.id,props.name]) : undefined;
      const id = props.id ?? fieldId ?? node.path;
      if (typeof id !== 'string' || !id || (props.id != null && id.startsWith('@')))
        throw new TypeError('Expected a nonempty id without a leading @');
      if (next.has(id)) throw new Error('Duplicate view id: ' + id);
      next.set(id, node);
      node.id = id;
      const prior = mounted.get(id);
      const old = prior?.form?.id === form?.id && prior?.props.name === props.name ? prior : undefined;
      if (node.widget) {
        const previous = old?.type === node.type ? old : undefined;
        // An invisible list has no meaningful page height. Use its previous
        // page to keep the scroll anchor while still validating new data.
        if (node.hidden && previous)
          node.hiddenHeight = previous.hiddenHeight ?? Math.max(1,previous.area.bottom-previous.area.top);
        // A controlled password may live in an unrelated state cell even
        // after the field disappears. Disable the whole view for its lifetime.
        if (handoff && props.password) handoff.save = undefined;
        if (!handoff?.resume?.widget(node,form)) initWidget(node, previous?.state);
      }
      bindForm(node, old);
      bindGroup(node, old);
      if (!node.visible || node.disabled || node.scope !== scope) continue;
      if (node.widget && area.y < area.top && !['menu','list','table','editor'].includes(node.type)) continue;
      if (node.interactive ?? props.focusable) {
        node.stop = true;
        stops.push(node);
        for (let group = node.focusGroup; group; group = group.parent) group.stops.push(node);
      }
    }
    // A responsive region can return before the user interacts with the
    // fallback control. Never pull focus back after a deliberate action.
    if (modal?.id!==scope?.id || (hiddenFocus && !next.has(hiddenFocus))) hiddenFocus = undefined;
    else if (active && next.get(active.id)?.hidden) hiddenFocus ??= active.id;
    if (modal || scope) {
      savedFocus = new Map(savedFocus);
      if (modal?.id !== scope?.id) {
        resetActions?.();
        if (active) savedFocus.set(modal?.id, {id:active.id, group:preferredGroup});
        const saved = savedFocus.get(scope?.id);
        preferred = saved?.id ?? initialFocus;
        preferredGroup = saved?.group;
      }
      for (const id of savedFocus.keys())
        if (id !== undefined && !next.get(id)?.props.modal) savedFocus.delete(id);
      modal = scope;
    }
    // A newly focused control may update its component from onFocus.
    components.prepare(draft);
    mounted = next;
    order = stops;
    root = modal ? (modal.visible && !modal.disabled ? modal : undefined)
      : frame.nodes.find(node => !node.parent && node.visible && !node.disabled);
    const restored = hiddenFocus && destination(hiddenFocus);
    if (restored) hiddenFocus = undefined;
    const resumed = handoff?.resume?.focus(mounted);
    if (handoff) handoff.resume = undefined;
    change(resumed ?? restored ?? destination(preferred) ?? groupEntry(mounted.get(preferredGroup)) ??
      order.find(node => node.props.autoFocus === true) ?? order[0],true);
    motion.sample(frame,declarations,mounted,active);
    let time, current;
    deadline = Infinity;
    const marquee = (key, value, width, length) => {
      if (!current) {
        time = now();
        current = new Map();
      }
      const previous = marquees?.get(key);
      const start = previous?.value === value && previous.width === width ? previous.start : time;
      current.set(key, {value,width,start});
      const distance = length-width;
      const cycle = pause*2 + interval*distance;
      const elapsed = Math.max(0,time-start) % cycle;
      const offset = Math.min(distance, Math.max(0,Math.floor((elapsed-pause)/interval)+1));
      const next = offset === 0 ? pause : offset === distance ? cycle : pause+offset*interval;
      deadline = Math.min(deadline, time + next-elapsed);
      return offset;
    };
    const cursor = paint(screen, frame, active, palette, motion.api.mode === 'full' ? marquee : undefined);
    router?.mount(frame.paintNodes ?? frame.nodes,screen,modal);
    image = output?.showsBitmap && !cursor ? exclusiveBitmap(frame,screen) : undefined;
    images = output?.showsPixels ? visibleBitmaps(frame) : undefined;
    drawings = output?.showsDrawings ? visibleDrawings(frame) : undefined;
    marquees = current;
    if (cursor) screen.showCursor(cursor.x, cursor.y);
    else screen.hideCursor();
    motion.notify();
  }

  async function deliver(target, key, result) {
    if (result === true) return;
    const {type, value, action} = result;
    trace?.(type,target);
    if (type === 'change') target.form?.errors.delete(target.props.name);
    const detail = {type, value, key, target:target.id};
    const handler = type === 'change' ? target.props.onChange :
      type === 'sort' ? target.props.onSort : target.props.onActivate;
    await handler?.(detail);
    await action?.(detail);
  }

  // Both inputs take the same capture, cancellation, form and notification path.
  async function perform(target, {key, deltaRows, apply, activate, wheel}, revision) {
    const before = active;
    const {event, stopped} = await route(target ?? root, key, trace);
    if (event.defaultPrevented || active !== before) return true;
    if (revision !== undefined && revision !== router.revision) return false;
    if (key.super || key.hyper || key.meta) {
      if (!stopped && !modal && onKey) {
        event.currentTarget=undefined;
        await onKey(event);
      }
      return event.defaultPrevented;
    }
    if (key.name === 'tab' || key.name === 'backtab') {
      if (move(key.shift || key.name === 'backtab' ? -1 : 1)) return true;
    }
    if (!deltaRows && target?.form && await formKey(target, key, focus, trace)) return true;
    let result;
    if (deltaRows) {
      result = await scroll(target,deltaRows,target === active,stopped,trace);
    } else if (apply) {
      result = apply();
    } else {
      result = target && widgetKey(target,key);
    }
    if (result) {
      if (!deltaRows && result === true) trace?.('widget',target);
      await deliver(target,key,result);
      if (activate && active === target && revision === router.revision)
        await perform(target,{key:{name:'enter'}},revision);
      return true;
    }
    // Pointer commands can synthesize arrows. Only an unhandled keyboard
    // arrow outside the scroll path can navigate an opted-in group.
    if (!stopped && !deltaRows && revision === undefined && target?.focusGroup) {
      const next = arrowTarget(target,key);
      if (next) { change(next); return true; }
    }
    if (!stopped && !modal && !wheel && onKey) {
      event.currentTarget = undefined;
      await onKey(event);
      if (trace && event.defaultPrevented) trace('prevent',undefined,{prevented:true});
    }
    return event.defaultPrevented;
  }

  async function dispatch(key) {
    if (disposed) throw Error('View is disposed');
    if (dispatching || changing || drawing) throw new Error('An event is already in progress');
    dispatching = true;
    let handled;
    try {
      const target = active ?? root;
      debug?.input(key.name,key.name === 'resize' ? undefined : target,order.indexOf(active));
      router?.cancel();
      if (key.name === 'resize') {
        trace?.('resize');
        router?.invalidate();
        await onResize?.(key);
        handled = true;
      } else {
        hiddenFocus = undefined;
        const arrow = !key.ctrl && (key.name === 'up' || key.name === 'down');
        let deltaRows;
        if (target && arrow) {
          // Preserve normal keyboard wrapping outside nested scrolling regions.
          for (let node = target; node; node = parentInScope(node)) {
            if (node.props.onScroll) {
              deltaRows = key.name === 'up' ? -1 : 1;
              break;
            }
          }
        }
        handled = await perform(deltaRows ? target : active,{key,deltaRows});
      }
      return handled;
    } finally {
      dispatching = false;
      trace?.(handled === undefined ? 'error' : handled ? 'handled' : 'unhandled');
    }
  }

  async function dispatchPointer(event) {
    if (disposed) throw Error('View is disposed');
    if (dispatching || changing || drawing) throw new Error('An event is already in progress');
    dispatching = true;
    let handled;
    try {
      debug?.input(event?.action,undefined,order.indexOf(active),true);
      handled = await router.dispatch(event,active,focus,perform);
      // A stale or out-of-bounds press is not an intentional focus change.
      if (handled && event?.action==='press') hiddenFocus = undefined;
      return handled;
    } finally {
      dispatching = false;
      trace?.(handled === undefined ? 'error' : handled ? 'handled' : 'unhandled');
    }
  }

  function inspect() {
    const snapshot = {components:components.inspect(), focusIndex:order.indexOf(active), focusCount:order.length};
    const layout = inspectGeometry(mounted.values());
    if (layout.length) snapshot.layout = layout;
    return snapshot;
  }

  function dispose() {
    if (disposed) return;
    if (dispatching || changing || drawing) throw Error('Finish the current event before disposing');
    disposed = true;
    router?.dispose();
    mounted.clear();
    savedFocus.clear();
    order = [];
    active = modal = root = marquees = image = undefined;
    deadline = Infinity;
    try { components.dispose(); }
    finally {
      output?.releaseInspector?.(motion);
      motion.api.dispose();
    }
  }

  const controller = {
    inspect, dispose,
    describe:()=>describeView(mounted.values(),modal,active),
    motion:motion.api,
    draw, dispatch, focus, nextUpdateIn, next:() => move(1), previous:() => move(-1),
    get focused() { return active?.id; },
  };
  if (router) {
    controller.dispatchPointer = dispatchPointer;
    controller.invalidatePointer = router.invalidate;
    Object.defineProperties(controller, {
      revision:{get:() => router.revision},
      dragEnabled:{get:() => router.dragEnabled},
      drag:{get:() => router.drag},
    });
  }
  return {controller,motion,components,get image() { return image; },get images() { return images; },get drawings() { return drawings; }};
}

/** Per-view elapsed milliseconds for decorative art. Owns no timers or reads. */
export function createAnimationClock({quietMs = 500, now = () => performance.now()} = {}) {
  if (!Number.isSafeInteger(quietMs) || quietMs < 0 || quietMs > 0x7fffffff)
    throw new RangeError('Invalid quietMs');
  let resume = now(), elapsed = 0;
  return {
    input() {
      const at = now();
      elapsed += Math.max(0, at - resume);
      resume = at + quietMs;
    },
    time() { return elapsed + Math.max(0, now() - resume); },
    remaining() { return Math.max(0, Math.ceil(resume - now())); },
  };
}

/** Check after each ordered event. A true result ends the current batch. */
export function createDispatchBudget({maxKeysPerTurn = 16, maxTurnMs = 8, now = () => performance.now()} = {}) {
  if (!Number.isSafeInteger(maxKeysPerTurn) || maxKeysPerTurn < 1 ||
      !Number.isFinite(maxTurnMs) || maxTurnMs <= 0) throw new RangeError('Invalid dispatch budget');
  let count = 0, start;
  return {
    begin() { count = 0; start = now(); },
    spent() {
      if (start === undefined) throw new Error('Call begin before spent');
      return ++count >= maxKeysPerTurn || now() - start >= maxTurnMs;
    },
  };
}

// A burst of due timers must not run every caller's paint before the next
// poll. Admit one cosmetic wake per turn. Reads and invalidations still
// resolve the original waiter immediately and withdraw its queued wake.
const pendingPaints = new Set();
let scheduledPaint;
function servicePaint() {
  scheduledPaint = undefined;
  const next = pendingPaints.values().next().value;
  if (!next) return;
  pendingPaints.delete(next);
  if (pendingPaints.size) scheduledPaint = setImmediate(servicePaint);
  next();
}
function enqueuePaint(next) {
  pendingPaints.add(next);
  if (!scheduledPaint) scheduledPaint = setImmediate(servicePaint);
}
function withdrawPaint(next) {
  if (pendingPaints.delete(next) && !pendingPaints.size && scheduledPaint) {
    clearImmediate(scheduledPaint);
    scheduledPaint = undefined;
  }
}

/** Drive a complete screen on an existing runApp view. */
export async function runView(ui, render, options = {}, viewLoop) {
  if (options.simulation && !viewLoop)
    throw TypeError('For fixed-step simulation use @lowtolerance/taf/ui/view with the game feature or the full SDK');
  const {tickMs} = options;
  if (options.simulation && tickMs!==undefined) throw TypeError('Choose simulation or tickMs');
  if (tickMs !== undefined && (!Number.isInteger(tickMs) || tickMs < 1 || tickMs > 0x7fffffff))
    throw new RangeError('tickMs must be an integer between 1 and 2147483647');
  const budget = createDispatchBudget(options);
  let batching = false, yieldDue = false;
  // A test host may drive view time and scheduled paints with the session
  // clock. Keep the CPU dispatch budget on real time in that case.
  const output = presentation.get(ui);
  const actions = actionMap(options);
  const phases = output?.keyPhases;
  const debug = output?.debug?.createView(options);
  // Only the worker's root view owns the bridge. A dialog (including a
  // second runView on the same host) cannot consume or replace its state.
  const preview = output?.preview;
  const owner = preview && !preview.canSave;
  const handoff = owner && preview.root === ui ? preview.begin(options.previewState) : undefined;
  const timers = output?.viewClock ?? globalThis;
  const now = options.now ?? (output?.viewClock && (() => timers.now()));
  const animation = createAnimationClock({quietMs: options.quietMs ?? 0, now});
  let done = false, result, wake;
  let dirty = true, tree, animationTimer, queuedPaint;
  const invalidate = () => { dirty = true; wake?.(); };
  const built = buildView({
    onInspect:options.onInspect,
    onSemantics:options.onSemantics,
    pointer:options.pointer,
    motion:options.motion,
    now,
    initialFocus:options.initialFocus,
    theme:options.theme,
    resetActions:actions?.controls.clear,
    onKey(event) {
      const action=actions?.dispatch(event.key);
      if (action===true) return; // duplicate press or another alias already held
      if (action || options.onKey) debug?.route('root');
      return action ? options.onAction(action,context) : options.onKey?.(event,context);
    },
    onResize() {
      actions?.controls.clear();
      return options.onResize?.(context);
    },
  },animation,invalidate,output,handoff,debug);
  const {controller:view,motion,components} = built;
  let loop, failure;
  const context = {
    get simulation() { return loop?.controls; },
    actions:actions?.controls,
    motion:view.motion,
    get drag() { return view.drag; },
    encoding:output?.encoding ?? 'utf8',
    get cols() { return ui.cols; },
    get rows() { return ui.rows; },
    get focused() { return view.focused; },
    get animationMs() { return animation.time(); },
    focus:view.focus,
    invalidate,
    confirm:(message, settings) => confirm(ui, message, {theme:options.theme, ...settings}),
    exit(value) {
      loop?.close();
      if (!done) result = value;
      done = true;
      invalidate();
    },
  };
  // Keep one read and one settlement handler across any number of repaints.
  // Racing the same read on every frame would retain a listener per update.
  const lifetime = new AbortController();
  const reuseTree = options.reuseTree === true && options.coalesceFrames === true;
  let read, ready = false, delayedWake, pointer, lastWidth, lastHeight, lastRevision;
  const input = cancel => pointer ? pointer.read(tickMs,cancel) : ui.key(tickMs,cancel);
  const settled = () => { ready = true; invalidate(); };
  if (owner) {
    // Require the input wait between completed frames. A nested child can
    // itself have a pending read while the root is still dispatching.
    const canSave = () => !!handoff && !!wake && !!read && !ready && !done && !dirty &&
      !components.pending && !handoff.busy() && !ui.signal?.aborted && !ui.inputPending;
    preview.canSave = canSave;
    preview.save = () => canSave() ? handoff.capture() : undefined;
  }
  // Keep one latest-frame request across slow writes. It must survive the
  // last manual Studio step even if the clock stays paused after that step.
  function simulationPaint() {
    if (output?.blocked()) output.afterDrain=invalidate;
    else invalidate();
  }
  function clearPaint() {
    if (output?.afterDrain===invalidate) output.afterDrain=undefined;
  }
  const lifecycle=options.simulation || actions ? {
    suspend() {
      actions?.controls.clear();
      phases?.open();
      loop?.suspend();
      clearPaint();
      motion.suspend();
    },
    resume() {
      motion.resume();
      phases?.open(actions?.controls);
      loop?.resume();
    },
  } : motion;
  activeMotion.set(ui,lifecycle);
  phases?.open(actions?.controls);
  const stopLoop = () => { loop?.close(); clearPaint(); };
  try {
    if (options.simulation) {
      loop=viewLoop(options.simulation,{
        timers,now:now ?? (()=>performance.now()),context,
        paint:simulationPaint,fps:output?.fps,
        plain:output?.plain,blocked:output?.blocked,
        fail(error) { failure={error};done=true;invalidate(); },
      });
      ui.signal?.addEventListener('abort',stopLoop,{once:true});
      if (ui.signal?.aborted) stopLoop();
      else loop.start();
    }
    if (options.pointer === true) {
      pointer = ui.openPointer?.();
      if (pointer) output?.mouse?.bind(view);
    }
    while (!done) {
      // Capture invalidations from render and focus callbacks now, but
      // finish flushing this frame before drawing the next one.
      const started = options.onFrame || debug ? performance.now() : 0;
      if (loop && dirty) clearPaint();
      const rebuild = dirty;
      dirty = false;
      if (!reuseTree && options.clear !== false) ui.screen.clear(options.theme?.base);
      const previous = tree;
      if (rebuild) tree = render(context);
      const queued = ui.inputPending === true;
      const coalesced = !!(options.coalesceFrames && batching && queued && !yieldDue && !done);
      // Default to remounting even the same object. A renderer can explicitly
      // reuse an immutable tree during a burst, never across a presentation,
      // resize or input handoff. Every key is still dispatched in order.
      const reuse = reuseTree && coalesced && !components.pending && tree === previous &&
        lastWidth === ui.cols && lastHeight === ui.rows && lastRevision === view.revision;
      if (!reuse) {
        if (reuseTree && options.clear !== false) ui.screen.clear(options.theme?.base);
        view.draw(ui.screen, tree);
        if (reuseTree) {
          lastWidth = ui.cols;
          lastHeight = ui.rows;
          lastRevision = view.revision;
        }
      }
      output?.debug?.render({durationMs:performance.now()-started,coalesced,yieldDue,simulation:loop?.controls});
      if (!coalesced) {
        if (output?.showsBitmap) output.image = built.image;
        if (output?.showsPixels) output.images = built.images;
        if (output?.showsDrawings) output.drawings = built.drawings;
        try {
          if (pointer) pointer.flush(view.revision, {drag:view.dragEnabled});
          else ui.flush();
        } finally {
          if (output?.showsBitmap) output.image = undefined;
          if (output?.showsPixels) output.images = undefined;
          if (output?.showsDrawings) output.drawings = undefined;
        }
      }
      options.onFrame?.({durationMs:performance.now()-started, coalesced, yieldDue});
      if (done) break;
      if (yieldDue) {
        await new Promise(resolve => setImmediate(resolve));
        batching = yieldDue = false;
        if (done) break;
      }
      const pending = ui.inputPending;
      if (pending === false) batching = false;
      let key;
      // Only the built-in host guarantees a synchronous dequeue. Recheck
      // after onFrame and any yield. The app signal still covers this read,
      // but there is no pending waiter to cancel or wake for animation.
      if (output && pending === true && !read && !dirty) {
        key = await input();
        dirty = true;
      } else {
        const update = Promise.withResolvers();
        wake = update.resolve;
        if (!read) {
          read = Promise.resolve(input(lifetime.signal));
          read.then(settled, settled);
        }
        // A marquee may appear or disappear during an external redraw.
        // Wake this frame only, preserving the reader and its idle deadline.
        const delay = view.nextUpdateIn();
        if (!dirty && delay !== undefined) {
          delayedWake = update.resolve;
          const present = () => {
            // A blocked display has already accepted a frame. Let drain wake
            // this view once, unless input or an app refresh gets here first.
            if (!output?.blocked()) update.resolve();
            else if (output.afterDrain!==invalidate) output.afterDrain = update.resolve;
          };
          animationTimer = timers.setTimeout(timers === globalThis && output && !now
            ? () => enqueuePaint(queuedPaint = present) : present, delay);
        }
        // A draw that always invalidates would otherwise starve timers and I/O.
        if (dirty) await new Promise(resolve => setImmediate(resolve));
        else await update.promise;
        if (queuedPaint) { withdrawPaint(queuedPaint); queuedPaint = undefined; }
        if (animationTimer !== undefined) timers.clearTimeout(animationTimer);
        if (output && output.afterDrain === delayedWake) output.afterDrain = undefined;
        animationTimer = delayedWake = undefined;
        wake = undefined;
        // An invalidation can resolve just before the pending read settles
        // in this turn. Give the reader its microtask before cosmetic work.
        if (!ready) await Promise.resolve();
        if (!ready) continue;
        key = await read;
        read = undefined;
        ready = false;
      }
      if (!done && key) {
        const mouse = pointer && key.kind === 'pointer';
        if (pointer && !mouse) key = key.key;
        if (key.name !== 'resize') animation.input();
        if (!batching) budget.begin();
        batching = true;
        const edge=key[report];
        if (mouse) await view.dispatchPointer(key);
        else if (!edge) await view.dispatch(key);
        else if (actions && edge.revision===phases?.revision) {
          if (edge.phase==='press') await view.dispatch(key);
          else if (edge.phase==='cancel') actions.controls.clear();
          else {
            // A release must never activate a widget or synthesize a second key.
            const action=actions.dispatch(key);
            if (action && action!==true) await options.onAction(action,context);
          }
        }
        yieldDue = budget.spent();
      }
    }
    if (failure) throw failure.error;
    return result;
  } finally {
    if (queuedPaint) withdrawPaint(queuedPaint);
    stopLoop();
    actions?.controls.clear();
    phases?.open();
    if (loop) ui.signal?.removeEventListener('abort',stopLoop);
    wake = undefined;
    if (owner) preview.canSave = preview.save = undefined;
    // An external exit or a failing redraw may leave a key read in flight.
    if (animationTimer !== undefined) timers.clearTimeout(animationTimer);
    if (output && output.afterDrain === delayedWake) output.afterDrain = undefined;
    if (activeMotion.get(ui) === lifecycle) activeMotion.delete(ui);
    lifetime.abort();
    try { pointer?.close(); }
    finally { view.dispose(); }
  }
}

/** Convenience entry point for an interactive local terminal. */
export async function run(render, options, viewLoop) {
  const { TerminalSession, Disconnected } = await import('../session/index.js');
  const { runApp } = await import('../runtime/index.js');
  const { stdioTransport } = await import('../transport/stdio.js');
  const terminal = stdioTransport();
  try {
    return await runApp(new TerminalSession(terminal,{bitmap:options?.bitmap}), ui => runView(ui, render, options, viewLoop));
  } catch (error) {
    if (!(error instanceof Disconnected)) throw error;
  } finally {
    terminal.close();
  }
}

// A nested app supplies an independent focus order, input ownership and
// cancellation. The runtime restores the caller's screen and cursor on return.
export function confirm(ui, message, {title = 'Confirm', theme, accept = 'OK',
  cancel = 'Cancel', resize = 'Resize or Esc', pointer = presentation.get(ui)?.mouse?.active} = {}) {
  const text = literal(message);
  const buttons = strWidth(accept)+strWidth(cancel)+12;
  const width = Math.max(24,buttons,strWidth(text)+4,strWidth(title)+6);
  return ui.push(child => runView(child, ({cols, rows, exit}) => {
    // Never offer OK with a partially visible question.
    const compact = h('text', null, resize);
    if (cols < Math.max(22,buttons) || rows < 5) return compact;
    const lines = [''];
    let used = 0;
    for (const glyph of text) {
      const cells = charWidth(glyph);
      if (used + cells > cols-4) {
        if (lines.length >= rows-4) return compact;
        lines.push('');
        used = 0;
      }
      lines[lines.length-1] += glyph;
      used += cells;
    }
    return h('box', {center:true, w:width, h:lines.length+4, title, kind:'double'},
      h('column', {gap:1},
        h('text', {align:'center'}, lines.join('\n')),
        h('row', {justify:'center', gap:2},
          h('button', {id:'no', onActivate:() => exit(false)}, cancel),
          h('button', {id:'yes', onActivate:() => exit(true)}, accept))));
  }, {
    clear:false, theme, pointer,
    onKey({key}, {exit}) { if (key.name === 'escape') exit(false); },
  }));
}
