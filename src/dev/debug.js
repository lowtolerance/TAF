import {getHeapStatistics} from 'node:v8';
import {debugView} from '../ui/view-debug.js';
import {presentation} from '../session/presentation.js';

const kinds = new Set(['row','column','box','layer','form','container','stack','text','button','surface',
  'input','checkbox','list','menu','tabs','editor','table','progress','formError','status']);
const phases = new Set(['input','capture','bubble','activate','change','sort','widget','form','focus',
  'blur','scroll','pointer','resize','prevent','root','handled','unhandled','error']);
const inputs = new Set(['text','paste','enter','escape','backspace','tab','backtab','delete','insert',
  'home','end','pageup','pagedown','up','down','left','right','resize','press','release','move',
  'cancel','wheel','pointer','other',...Array.from({length:12},(_,i)=>'f'+(i+1))]);
const inputType = name=>name==='char' ? 'text' : inputs.has(name) ? name : 'other';
const ms = value=>Math.round(value*1000)/1000;

function scalars(raw,state) {
  if (!raw) return;
  const values = Object.create(null);
  for (const key of Object.keys(raw).slice(0,8)) {
    if (state ? !/^\d{1,5}$/.test(key) : !/^[A-Za-z_$][A-Za-z_$0-9]{0,47}$/.test(key)) continue;
    const value = Object.getOwnPropertyDescriptor(raw,key)?.value;
    if (typeof value==='boolean' || Number.isFinite(value)) values[key] = value;
  }
  if (Object.keys(values).length) return values;
}

function component(data) {
  const {index,name,x,y,w,h} = data;
  const item = {index,name:typeof name==='string' && /^[A-Za-z_$][\w$]{0,47}$/.test(name) ? name : 'Anonymous'};
  if ([x,y,w,h].every(n=>Number.isSafeInteger(n) && n>=0)) Object.assign(item,{x,y,w,h});
  const props = scalars(data.props,false), state = scalars(data.state,true);
  if (props) item.props = props;
  if (state) item.state = state;
  return item;
}

// Only one previous screen is needed for exact logical cell comparisons.
// It never enters the event ring or any report. Release it on disconnect.
function changes(screen,previous) {
  const size = screen.cols*screen.rows;
  if (!previous || previous.cols!==screen.cols || previous.rows!==screen.rows) return size;
  let changed = 0;
  for (let i=0;i<size;i++) {
    if (previous.ch[i]!==screen.ch[i] || previous.fg[i]!==screen.fg[i] ||
        previous.bg[i]!==screen.bg[i] || previous.at[i]!==screen.at[i]) changed++;
  }
  return changed;
}

// One recorder belongs to one caller and one generation. No event sink,
// global logger, app-provided object or callback runs on the render path.
export function debugSession(session,{generation=1,capacity=64,budgetMs=1000/60}={}) {
  let output = presentation.get(session);
  if (!output || typeof session.flush!=='function' || typeof session.key!=='function' ||
      !session.screen || session.closed || !session.signal || !Array.isArray(session.queue))
    throw TypeError('Expected an open TAF terminal session');
  if (output.debug) throw Error('A debugger is already attached');
  if (!Number.isSafeInteger(generation) || generation<1 || !Number.isInteger(capacity) ||
      capacity<1 || capacity>256 || !Number.isFinite(budgetMs) || budgetMs<0.001 || budgetMs>60000)
    throw RangeError('Expected a positive generation, 1–256 events and a 0.001–60000 ms frame budget');
  const start = performance.now(), ring = new Array(capacity), scopes = [];
  let seq = 0, step = 0, frames = 0, effects = 0, subscriptions = 0;
  let components = [], focus = -1, focusCount = 0, previous, pending = false;
  let renderMs = 0, closed = false, detached = false, frozen;
  const frame = {durationMs:0,budgetMs:ms(budgetMs),overBudget:false,changedCells:0,
    cols:session.cols,rows:session.rows,maxMs:0,misses:0,coalesced:0,yields:0};
  const transport = {bytes:0,cells:0,queueHighWater:session.queue.length,blockedWrites:0,deferredFlushes:0,overflows:0};
  const motion = {timelines:0,playing:0,skippedFrames:0,voicesStarted:0,voicesDropped:0};
  const record = (kind,data)=>{
    if (detached) return;
    const slot = seq%capacity;
    ring[slot] = {seq:++seq,step,frame:frames,atMs:ms(performance.now()-start),kind,...data};
  };
  const listeners = new WeakSet();
  function service(kind,phase,token) {
    if (detached) return;
    if (kind==='subscription') {
      if (phase==='subscribe' || phase==='watch') {
        listeners.add(token);
        subscriptions++;
      } else if (listeners.delete(token)) subscriptions--;
    }
    record(kind,{phase});
  }
  function clearView() {
    if (frame.simulation) delete frame.simulation;
    components = [];
    focus = -1;
    focusCount = 0;
    effects = 0;
    for (const key of Object.keys(motion)) motion[key] = 0;
  }
  function detachScope() {
    const parent = scopes.pop();
    if (parent) {
      ({components,focus,focusCount,effects,pending,renderMs} = parent);
      Object.assign(motion,parent.motion);
    }
  }
  const bridge = {
    createView:options=>debugView(bridge,options),
    service,
    enter() {
      const parent = scopes.length ? {components,focus,focusCount,effects,pending,renderMs,motion:{...motion}} : undefined;
      clearView();
      pending = false;
      renderMs = 0;
      scopes.push(parent);
      record('session',{phase:'enter',depth:scopes.length});
    },
    leave() {
      record('session',{phase:'leave',depth:scopes.length});
      detachScope();
    },
    fault(phase) { record('fault',{phase}); },
    effect(phase) { record('effect',{phase}); },
    input(name) { record('input',{input:inputType(name)}); },
    queue(size) { transport.queueHighWater = Math.max(size,transport.queueHighWater); },
    pressure(field) { transport[field]++; },
    route({phase,input,node,component:index,focus,prevented,stopped}) {
      if (!phases.has(phase)) return;
      const item = {phase};
      if (input!==undefined) item.input = inputType(input);
      if (kinds.has(node)) item.node = node;
      if (Number.isInteger(index) && index>=0 && index<32) {
        item.component = index;
        const owner = components.find(c=>c.index===index);
        if (owner) item.name = owner.name;
      }
      if (Number.isSafeInteger(focus)) item.focus = focus;
      if (prevented) item.prevented = true;
      if (stopped) item.stopped = true;
      record('route',item);
    },
    view(data) {
      clearView();
      components = data.components.slice(0,32).map(component);
      ({focus,focusCount,effects} = data);
      for (const timeline of data.timelines ?? []) {
        motion.timelines++;
        if (timeline.status==='playing') motion.playing++;
        motion.skippedFrames += timeline.skippedFrames;
        motion.voicesStarted += timeline.audio?.started ?? 0;
        motion.voicesDropped += timeline.audio?.dropped ?? 0;
      }
      pending = true;
    },
    render({durationMs,coalesced,yieldDue,simulation}) {
      if (simulation) {
        const {tick,dropped,pending,rejected,paused}=simulation;
        frame.simulation={tick,dropped,pending,rejected,paused};
      }
      renderMs = durationMs;
      if (coalesced) frame.coalesced++;
      if (yieldDue) frame.yields++;
    },
    frame(screen) {
      if (detached) return;
      if (!pending) clearView();
      pending = false;
      frames++;
      frame.cols = screen.cols;
      frame.rows = screen.rows;
      frame.durationMs = ms(renderMs);
      frame.maxMs = Math.max(frame.maxMs,frame.durationMs);
      frame.overBudget = renderMs>budgetMs;
      if (frame.overBudget) frame.misses++;
      renderMs = 0;
      frame.changedCells = changes(screen,previous);
      previous = screen.snapshot();
      record('frame',{changedCells:frame.changedCells,durationMs:frame.durationMs,focus,
        ...(frame.simulation && {tick:frame.simulation.tick})});
    },
    write(packet) {
      if (packet?.ch) transport.cells += packet.cols*packet.rows;
      else transport.bytes += packet.byteLength ?? 0;
    },
    shutdown() {
      previous = undefined;
      closed = true;
      record('session',{phase:'close',depth:scopes.length});
    },
  };
  function read() {
    const elapsed = performance.now()-start;
    // Use a 1 ms minimum denominator for short synthetic sessions.
    const rate = n=>Math.round(n*1000/Math.max(1,elapsed));
    const events = [];
    for (let i=Math.max(0,seq-capacity);i<seq;i++) events.push(ring[i%capacity]);
    return {schema:1,generation,step,frames,dropped:Math.max(0,seq-capacity),closed,
      elapsedMs:ms(elapsed),heapBytes:getHeapStatistics().used_heap_size,depth:scopes.length,
      focus,focusCount,effects,subscriptions,components,events,frame,motion,
      transport:{...transport,queueDepth:session.queue.length,
        bytesPerSecond:rate(transport.bytes),cellsPerSecond:rate(transport.cells)}};
  }
  output.debug = bridge;
  record('session',{phase:'attach',depth:0});
  return Object.freeze({
    step(index) {
      if (!Number.isSafeInteger(index) || index<0) throw RangeError('Expected a nonnegative step');
      step = index;
      record('step',{phase:'begin'});
    },
    settle() { record('step',{phase:'settled'}); },
    log(level,code,value) {
      if (!['info','warn','error'].includes(level) || typeof code!=='string' ||
          !/^[A-Z][A-Z0-9_.]{0,47}$/.test(code) || (value!==undefined && !Number.isFinite(value)))
        throw TypeError('Expected a severity, uppercase diagnostic code and optional finite number');
      record('log',{phase:level,name:code,...value!==undefined && {value}});
    },
    snapshot() { return structuredClone(frozen ?? read()); },
    close() {
      if (detached) return;
      record('session',{phase:'detach',depth:scopes.length});
      // Events and component records are replaced, never edited. Only the
      // frame and motion counters can still change while an app unwinds.
      frozen = {...read(),frame:{...frame},motion:{...motion}};
      detached = true;
      while (scopes.length) detachScope();
      previous = undefined;
      ring.fill(undefined);
      delete output.debug;
      output = session = undefined;
    },
  });
}

export function formatDebug(report) {
  const {frame,transport:t,motion:m} = report;
  const lines = [
    'TAF debug · generation '+report.generation+' · step '+report.step+' · '+report.frames+' frames',
    'Render '+frame.durationMs+' ms / '+frame.budgetMs+' ms · '+frame.changedCells+' changed cells · '+frame.misses+' over budget',
    'Transport '+t.bytes+' bytes ('+t.bytesPerSecond+' B/s) · '+t.cells+' cells ('+t.cellsPerSecond+' cells/s)',
    'Queue peak '+t.queueHighWater+' · '+t.overflows+' overflows · '+t.blockedWrites+' blocked · '+t.deferredFlushes+' deferred',
    'Motion '+m.playing+'/'+m.timelines+' playing · '+m.skippedFrames+' skipped · '+m.voicesStarted+' voices · '+m.voicesDropped+' dropped',
    'Heap '+(report.heapBytes/1048576).toFixed(1)+' MiB · '+report.effects+' effects · '+report.subscriptions+' subscriptions',
  ];
  for (const item of report.components) {
    const values = [item.props && 'props '+JSON.stringify(item.props),item.state && 'state '+JSON.stringify(item.state)].filter(Boolean);
    const bounds = item.w===undefined ? '' : ' ('+item.x+','+item.y+') '+item.w+'×'+item.h;
    lines.push([item.name+bounds,...values].join(' · '));
  }
  if (report.dropped) lines.push(report.dropped+' earlier events discarded');
  for (const e of report.events) {
    const detail = [e.kind,e.phase,e.input,e.node,e.name,e.value,e.prevented && 'prevented',e.stopped && 'stopped',
      e.tick!==undefined && 'tick '+e.tick,
      e.kind==='frame' && e.changedCells+' cells'].filter(v=>v!==undefined && v!==false);
    lines.push('#'+e.seq+' s'+e.step+' f'+e.frame+'  '+detail.join(' '));
  }
  return lines.join('\n');
}
