import {setImmediate as turn, setTimeout as delay} from 'node:timers/promises';
import {inspectSession} from '../dev/inspect.js';
import {debugSession} from '../dev/debug.js';
import {presentation} from '../session/presentation.js';
import {viewCapabilities} from '../session/capabilities.js';
import {checkSeed, noise} from '../ui/transition-kind.js';
import {runApp} from '../runtime/index.js';
import {Disconnected, TerminalSession} from '../session/index.js';
import {makeCaps} from '../term/caps.js';
import {MemoryTransport} from '../transport/memory.js';

// Reuse the animation toolkit's deterministic sampler with a private index.
export function createTestRandom(seed) {
  checkSeed(seed);
  let i = 0;
  return () => noise(i++, seed);
}

const trackTimers = new WeakMap();
const nextWake = new WeakMap();

// The decoder and the session share a caller-local clock. Tests may pass it
// to application code explicitly. Global timers and other callers are untouched.
export function createTestClock() {
  const timers = new Map();
  let time = 0, serial = 0;
  function deadline(ms) {
    if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isSafeInteger(time + ms))
      throw RangeError('Expected a nonnegative number of whole milliseconds');
    return time + ms;
  }
  const clock = {
    now:() => time,
    get pending() { return timers.size; },
    setTimeout(fn,ms) {
      if (typeof fn !== 'function') throw TypeError('Expected a timer callback');
      timers.set(++serial, {fn, at:deadline(ms)});
      return serial;
    },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = deadline(ms);
      // One tick per step, in deadline order. Newly armed timers run on
      // a subsequent advance so a repeating zero timer cannot trap a test.
      time = target;
      for (const [id,timer] of [...timers].sort((a,b) => a[1].at-b[1].at)) {
        if (timer.at > target) break;
        if (timers.delete(id)) timer.fn();
      }
    },
  };
  // Count only timers armed by this capture, even if an older timer fired.
  trackTimers.set(clock, () => {
    const start = serial;
    return () => [...timers.keys()].filter(id => id > start).length;
  });
  nextWake.set(clock,()=>{
    if (!timers.size) return 16;
    let delay=1000;
    for (const timer of timers.values()) delay=Math.min(delay,timer.at-time);
    return Math.max(0,delay);
  });
  return clock;
}

const keys = {
  enter:'\r', tab:'\t', backtab:'\x1b[Z', escape:'\x1b', backspace:'\x7f',
  home:'\x1b[H', end:'\x1b[F', up:'\x1b[A', down:'\x1b[B', right:'\x1b[C', left:'\x1b[D',
  insert:'\x1b[2~', delete:'\x1b[3~', pageup:'\x1b[5~', pagedown:'\x1b[6~',
  ...Object.fromEntries([11,12,13,14,15,17,18,19,20,21,23,24].map((n,i) => ['f'+(i+1),'\x1b['+n+'~'])),
};

// Preserve the modifiers native terminal reports can actually express.
// Keep these named bindings separate from printable characters and text.
const modified = new Map();
for (const name of ['up','down','left','right','home','end'])
  modified.set('shift-'+name,[{name,shift:true},'\x1b[1;2'+keys[name].at(-1)]);
for (const name of 'abcdefghijklmnopqrstuvwxyz')
  modified.set('ctrl-'+name,[{name,ctrl:true},String.fromCharCode(name.charCodeAt(0)-96)]);

function pair(value) {
  return Array.isArray(value) && value.length === 2 &&
    Number.isInteger(value[0]) && Number.isInteger(value[1]);
}

export function validateStep(step, {cols,rows,cells}) {
  if (!step || typeof step !== 'object' || Object.keys(step).length !== 1)
    throw TypeError('Expected one operation per step');
  const [op] = Object.keys(step);
  const value = step[op];
  if (op === 'advance') {
    if (value==='frame') return;
    if (!Number.isSafeInteger(value) || value < 0) throw RangeError('Expected nonnegative whole milliseconds');
    return;
  }
  if (op === 'resize') {
    if (!pair(value) || value[0] < 1 || value[1] < 1 || value[0] > 300 || value[1] > 120)
      throw RangeError('Expected resize [cols,rows] between 1x1 and 300x120');
    return;
  }
  const inside = ([col,row])=>col>=0 && row>=0 && col<cols && row<rows;
  if (op === 'drag') {
    if (!Array.isArray(value) || value.length<2 || value.length>64)
      throw RangeError('Expected a drag path of 2 to 64 cells');
    let moved = false;
    for (const point of value) {
      if (!pair(point) || !inside(point)) throw RangeError('Expected drag cells inside the terminal');
      if (point[0]!==value[0][0] || point[1]!==value[0][1]) moved = true;
    }
    if (!moved) throw RangeError('Use click for a stationary gesture');
    return;
  }
  if (op === 'wheel') {
    if (!Array.isArray(value) || value.length!==3 || !pair(value.slice(0,2)) ||
        !inside(value) || ![-1,1].includes(value[2]))
      throw RangeError('Expected wheel [col,row,-1 or 1] inside the terminal');
    return;
  }
  if (op === 'click' || op === 'tap') {
    if (op === 'tap' && !cells) throw TypeError('A touch tap requires the web profile');
    if (!pair(value) || !inside(value))
      throw RangeError('Expected a zero-based '+op+' [col,row] inside the terminal');
    return;
  }
  if (op === 'key' && typeof value === 'string' && (Object.hasOwn(keys,value) || modified.has(value))) return;
  if (op !== 'key' && op !== 'text') throw TypeError('Expected key, text, click, tap, drag, wheel, resize or advance');
  const text = op === 'key' && value === 'space' ? ' ' : value;
  if (typeof text !== 'string' || !text || text.length > 1024 || /\p{Cc}|\p{Cs}/u.test(text))
    throw TypeError('Expected 1 to 1024 printable characters');
  if (op === 'key' && [...text].length !== 1) throw TypeError('Unknown key. Use a key name or one character');
}

function pointer(wire, revision, action, [col,row,deltaRows=0]) {
  const wheel = action==='wheel';
  if (wire.cells) wire.send({kind:'pointer',action,col,row,revision,
    button:wheel?null:0,deltaRows,ctrl:false,alt:false,shift:false});
  else {
    const button = wheel ? (deltaRows<0?64:65) : action==='move'?32:0;
    wire.send(wire.caps.encode('\x1b[<'+button+';'+(col+1)+';'+(row+1)+(action==='release'?'m':'M')));
  }
}

function dispatch(step, wire, frame, clock, mouse) {
  const [op] = Object.keys(step);
  const value = step[op];
  if (op === 'advance') {
    if (value!=='frame') return clock.advance(value);
    if (!nextWake.has(clock)) throw TypeError('Frame stepping requires createTestClock()');
    return clock.advance(nextWake.get(clock)());
  }
  if (op === 'resize') return wire.resize(...value);
  // The web host normalizes a primary touch tap into a press and release.
  if (op === 'click' || op === 'tap' || op === 'wheel') {
    if (!mouse || (wire.cells && !frame.pointerRevision))
      throw Error('Pointer step requires a pointer-enabled view and mouse input');
    if (op==='wheel') return pointer(wire,frame.pointerRevision,'wheel',value);
    for (const action of ['press','release']) pointer(wire,frame.pointerRevision,action,value);
    return;
  }
  if (op === 'key' && modified.has(value)) {
    const [event,bytes] = modified.get(value);
    return wire.send(wire.cells ? {...event} : wire.caps.encode(bytes));
  }
  if (op === 'key' && typeof value === 'string' && Object.hasOwn(keys,value)) {
    if (wire.cells) wire.send({name:value});
    else {
      wire.send(wire.caps.encode(keys[value]));
      // Byte terminals must disambiguate a standalone ESC from a CSI prefix.
      if (value === 'escape') clock.advance(50);
    }
    return;
  }
  const text = op === 'key' && value === 'space' ? ' ' : value;
  if (wire.cells) for (const ch of text) wire.send({name:'char',ch});
  else wire.send(wire.caps.encode(text));
}

function snapshot(screen) {
  return {...screen.snapshot(), cursor:{...screen.cursor}};
}

// Only the last presented logical frame survives. A transport transcript is
// separate because CP437 fallback and color downgrade occur during encoding.
export function captureApp(app, options) {
  return runCapture(app,options);
}

// Do not attach a session's private evidence to an application-owned error.
// It might be frozen, shared across callers or even a primitive.
export class CaptureFailure extends Error {
  constructor(cause,debug) {
    super(cause?.message ?? 'Application failure',{cause});
    this.code = 'TAF_CAPTURE';
    this.debug = debug;
  }
}

export async function runCapture(app,options,driver,host) {
  if (options?.debug === undefined || options.debug === false) return execute(app,options,driver,undefined,host);
  if (options.debug !== true) throw TypeError('Expected a boolean debug option');
  let recorder;
  try {
    const capture = await execute(app,options,driver,session=>recorder=debugSession(session),host);
    capture.debug = recorder.snapshot();
    return capture;
  } catch (error) {
    if (!recorder) throw error;
    throw new CaptureFailure(error,recorder.snapshot());
  } finally {
    recorder?.close();
  }
}

// The recording driver observes an input boundary synchronously. It never
// owns a second session reader or a different render or input path.
async function execute(app, {
  profile='web', cols=80, rows=25, plain=false, clock=createTestClock(), services={},
  steps=[], mouse, inspect=false, timeoutMs=5000, reducedMotion=false, seed, resources,
} = {}, driver, attach, host) {
  if (typeof app !== 'function') throw TypeError('Expected an application function');
  if (!Array.isArray(steps) || steps.length > 1024) throw RangeError('Expected at most 1024 capture steps');
  if (['setTimeout','clearTimeout','advance'].some(method => typeof clock?.[method] !== 'function'))
    throw TypeError('Expected a test clock. Use createTestClock()');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 0x7fffffff)
    throw RangeError('Expected a positive capture timeout in milliseconds');
  const cells = profile === 'web', caps = makeCaps(profile);
  if (mouse === undefined) mouse = !plain && (cells || steps.some(s => s?.click || s?.drag || s?.wheel));
  if (typeof mouse !== 'boolean' || (plain && mouse)) throw TypeError('Invalid mouse option for capture');
  if (typeof reducedMotion !== 'boolean') throw TypeError('Expected a boolean reducedMotion option');
  if (seed !== undefined) {
    if ('random' in services) throw TypeError('Choose either a seed or a random service');
    services = {...services,random:createTestRandom(seed)};
  }
  const probes = Object.entries(resources ?? {});
  if (probes.length > 32 || probes.some(([name,read])=>
    !/^[a-z][a-z0-9._-]{0,47}$/i.test(name) || typeof read !== 'function'))
    throw TypeError('Use up to 32 named resource counters');
  const timersBefore = clock.pending;
  const countTimers = trackTimers.get(clock)?.();
  const wire = new MemoryTransport({cols,rows,caps,cells});
  // Qualification controls the in-memory host, never public replay options.
  host?.open(wire);
  const chunks = [];
  let frame, semantics = [], pending, inspector, bytes = 0, outcome;
  function collect() {
    for (const chunk of wire.take()) {
      if (cells) frame = chunk;
      else {
        bytes += chunk.length;
        if (bytes > 4*1024*1024) throw RangeError('Capture exceeds 4 MiB. Shorten the trace');
        chunks.push(chunk);
      }
    }
  }
  // Capture byte screens at flush time too. Reading the back buffer after
  // exit can accidentally record an unflushed edit or a restored parent.
  class CaptureSession extends TerminalSession {
    flush() {
      super.flush();
      // Metadata belongs to the presented view. A later manual flush must
      // never inherit a previous component's focus or semantics.
      semantics = pending ?? [];
      pending = undefined;
      inspector = inspection?.();
      if (!cells) frame = snapshot(this.screen);
      collect();
    }
  }
  const session = new CaptureSession(wire, {
    mouse,plain,clock,diagnostics:true,onSemantics:items => { pending = items; },
  });
  const output = presentation.get(session);
  if (typeof clock.now === 'function') output.viewClock = clock;
  if (reducedMotion) output.reduced = true;
  const inspection = inspect === true || attach ? inspectSession(session,{includeMotion:true}) : undefined;
  const recorder = attach?.(session);
  recorder?.step(0);
  frame = snapshot(session.screen);
  const deadline = performance.now() + timeoutMs;
  // Observe rejections immediately, including during disconnect and timeouts.
  const finished = runApp(session,app,services).then(
    result => { outcome = {result}; }, error => { outcome = {error}; });
  let timedOut = false;
  function checkTime() {
    if (performance.now() < deadline) return;
    timedOut = true;
    throw Error('Capture timed out waiting for input or exit');
  }
  async function settle() {
    await turn();
    while (!outcome && !(session.reading && !session.queue.length)) {
      checkTime();
      await delay(1);
    }
    if (outcome && 'error' in outcome) throw outcome.error;
    checkTime();
    collect();
    recorder?.settle();
  }
  const lifecycle = {};
  let captured = false;
  try {
    await settle();
    let start = 0;
    for (let i = 0; ; i++) {
      // Keep timing outside the logical view used for deterministic snapshots.
      const point = driver && {frame,semantics,exited:!!outcome};
      if (host) {
        point.capabilities = viewCapabilities(session);
        point.wireBase64 = Buffer.concat(chunks.slice(start)).toString('base64');
        start = chunks.length;
      }
      const step = driver ? driver(point,i,session.diagnostics) : steps[i];
      if (driver ? step === undefined : i >= steps.length) break;
      recorder?.step(i+1);
      if (i >= 1024) throw RangeError('Expected at most 1024 capture steps');
      if (outcome) throw Error('Application exited before step '+(i+1));
      validateStep(step,wire);
      if (step.drag) {
        // Settle each report to preserve the exact path despite transport
        // coalescing, but expose just one step/checkpoint for the gesture.
        for (const [j,point] of step.drag.entries()) {
          if (!output.mouse?.drag || !output.mouse.revision)
            throw Error('Drag requires a drag-enabled view and mouse input');
          const action = j===0 ? 'press' : j===step.drag.length-1 ? 'release' : 'move';
          pointer(wire,output.mouse.revision,action,point);
          await settle();
          if (outcome) break;
        }
        continue;
      }
      dispatch(step,wire,frame,clock,mouse);
      // A delivered click settles the active reader synchronously. Byte
      // sessions without a pointer owner silently discard the SGR reports.
      if ((step.click || step.tap || step.wheel) && session.reading) throw Error('Pointer step requires a pointer-enabled view');
      await settle();
    }
    const {cols,rows,ch,fg,bg,at} = frame;
    const raw = Buffer.concat(chunks,bytes);
    const text = plain ? caps.decode(raw) :
      Array.from({length:rows},(_,y) => ch.slice(y*cols,(y+1)*cols).join('')).join('\n');
    captured = true;
    return {profile,cols,rows,text,semantics,wireBase64:raw.toString('base64'),
      frame:{...frame,fg:[...fg],bg:[...bg],at:[...at]},diagnostics:session.diagnostics,
      lifecycle,...(inspector && {inspector}),exited:!!outcome,result:outcome?.result};
  } finally {
    session.close();
    if (!outcome && !timedOut) {
      const stop = new AbortController();
      try {
        const budget = Math.max(1,Math.ceil(deadline-performance.now()));
        await Promise.race([finished,delay(budget,null,{signal:stop.signal})]);
        if (!outcome) throw Error('Capture timed out waiting for application teardown');
        if ('error' in outcome && !(outcome.error instanceof Disconnected)) throw outcome.error;
      } finally { stop.abort(); }
    }
    // Run only for a successful capture. A probe must not mask an app fault.
    if (captured && probes.length) lifecycle.resources = Object.fromEntries(probes.map(([key,read]) => {
      const count = read();
      if (!Number.isSafeInteger(count) || count < 0) throw TypeError('Invalid resource count for '+key);
      return [key,count];
    }));
    Object.assign(lifecycle,{
      sessionClosed:session.closed, transportClosed:wire.closed, settled:!!outcome,
      reading:session.reading, transferring:session.transferring,
      transportListeners:wire.eventNames().reduce((n,key)=>n+wire.listenerCount(key),0),
      timersBefore, timersAfter:clock.pending, ...(countTimers && {newTimers:countTimers()}),
    });
  }
}
