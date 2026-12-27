import {CaptureFailure, runCapture, validateStep} from './capture.js';
import {assertSnapshot, snapshotCapture, validateSnapshot} from './compare.js';
import {checkSeed} from '../ui/transition-kind.js';
import {makeCaps} from '../term/caps.js';

// Clip by serialized size as well as by step count. Avoid retaining a full
// copy of the growing wire transcript at each observation.
export const maxTraceBytes = 12 * 1024 * 1024;
function charge(bytes) {
  if (bytes > maxTraceBytes) throw RangeError('Trace exceeds 12 MiB. Record a shorter interaction');
}
const sizeOf = value => Buffer.byteLength(JSON.stringify(value));

function fields(value,names) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !names.includes(key))) throw TypeError('Invalid trace fields');
}

// No app path, export, timeout, service, script or runtime result is accepted
// from a recording. Replaying always uses the developer's chosen application.
export function readTrace(value) {
  const json = JSON.stringify(value);
  if (!json) throw TypeError('Expected a schema 1 trace');
  charge(Buffer.byteLength(json));
  const trace = JSON.parse(json);
  fields(trace,['schema','options','steps','checkpoints']);
  const {schema,options,steps,checkpoints} = trace;
  if (schema !== 1 || !Array.isArray(steps) || steps.length > 1024 ||
      !Array.isArray(checkpoints) || checkpoints.length !== steps.length+1)
    throw TypeError('Expected a schema 1 trace with one checkpoint per step plus startup');
  fields(options,['profile','cols','rows','plain','mouse','reducedMotion','seed']);
  const {profile,cols,rows,plain,mouse,reducedMotion,seed} = options;
  if (typeof profile !== 'string' || [plain,mouse,reducedMotion].some(v => typeof v !== 'boolean') ||
      (plain && (profile === 'web' || mouse))) throw TypeError('Invalid trace options');
  makeCaps(profile);
  if (seed !== undefined) checkSeed(seed);
  validateStep({resize:[cols,rows]},{});
  const geometry = {cols,rows,cells:profile==='web'};
  for (const [i,point] of checkpoints.entries()) {
    fields(point,['snapshot','exited']);
    const {snapshot,exited} = point;
    if (typeof exited !== 'boolean' || (exited && i < steps.length)) throw TypeError('Invalid trace exit');
    validateSnapshot(snapshot);
    if ((snapshot.wireBase64 !== undefined) !== (!geometry.cells && i === steps.length))
      throw TypeError('Expected wire output only at the last byte checkpoint');
    if (i < steps.length) {
      const step = steps[i];
      validateStep(step,geometry);
      if ((step.click || step.tap || step.drag || step.wheel) && !mouse) throw TypeError('Trace requires mouse input');
      if (step.resize) [geometry.cols,geometry.rows] = step.resize;
    }
  }
  return trace;
}

export async function recordApp(app, {
  profile='web', cols=80, rows=25, plain=false, steps=[], next,
  mouse, reducedMotion=false, seed, services, resources, inspect, debug, timeoutMs,
} = {}) {
  if (next !== undefined && (typeof next !== 'function' || steps.length))
    throw TypeError('Use either steps or a synchronous next function');
  if (!Array.isArray(steps) || steps.length > 1024) throw RangeError('Expected at most 1024 capture steps');
  if (mouse === undefined) mouse = !plain && (profile === 'web' || !!next || steps.some(s => s?.click || s?.drag || s?.wheel));
  const options = {profile,cols,rows,plain,mouse,reducedMotion,...(seed !== undefined && {seed})};
  const trace = {schema:1,options,steps:[],checkpoints:[]};
  let bytes = sizeOf(trace);
  const capture = await runCapture(app,{...options,services,resources,inspect,debug,timeoutMs},(view,i) => {
    const point = {snapshot:snapshotCapture(view),exited:view.exited};
    bytes += sizeOf(point)+1;
    charge(bytes);
    trace.checkpoints.push(point);
    const step = next ? (view.exited ? undefined : next(structuredClone(point.snapshot),i)) : steps[i];
    if (step === undefined && (next || i === steps.length)) return;
    if (!step || typeof step !== 'object' || typeof step.then === 'function')
      throw TypeError('Expected a synchronous capture step');
    const input = structuredClone(step);
    bytes += sizeOf(input)+1;
    charge(bytes);
    trace.steps.push(input);
    return input;
  });
  if (profile !== 'web') trace.checkpoints.at(-1).snapshot.wireBase64 = capture.wireBase64;
  return {capture,trace:readTrace(trace)};
}

function divergence(point,actual,i) {
  try {
    assertSnapshot(point.snapshot,actual.snapshot);
    if (point.exited !== actual.exited) throw Error('Application exit changed');
  } catch (error) {
    const where = i === 0 ? 'at startup' : 'after step '+i;
    return Object.assign(Error('Replay diverged '+where+'. '+error.message,{cause:error}),
      {code:'TAF_REPLAY',step:i,diff:error.diff,expectedExit:point.exited,actualExit:actual.exited});
  }
}

export async function replayApp(app,trace,{services,resources,inspect,debug,timeoutMs}={}) {
  const {options,steps,checkpoints} = readTrace(trace);
  let at = 0, mismatch;
  const capture = await runCapture(app,{...options,services,resources,inspect,debug,timeoutMs},(view,i) => {
    // The final byte transcript is available once runCapture returns.
    if (i < steps.length) {
      mismatch = divergence(checkpoints[i],{snapshot:snapshotCapture(view),exited:view.exited},i);
      if (mismatch) throw mismatch;
      at = i+1;
    }
    return steps[i];
  }).catch(error => {
    const evidence = debug && error instanceof CaptureFailure ? {debug:error.debug} : {};
    if (evidence.debug) error = error.cause;
    // Only annotate a mismatch produced by this comparison, never app errors.
    if (mismatch && error===mismatch) throw Object.assign(mismatch,evidence);
    const where = at ? 'at step '+at : 'at startup';
    throw Object.assign(Error('Replay failed '+where+'. '+(error?.message ?? 'Application failure'),{cause:error}),
      {code:'TAF_REPLAY',step:at,...evidence});
  });
  mismatch = divergence(checkpoints.at(-1),{
    snapshot:snapshotCapture(capture,{wire:options.profile!=='web'}),exited:capture.exited,
  },steps.length);
  if (mismatch) throw Object.assign(mismatch,capture.debug && {debug:capture.debug});
  return capture;
}
