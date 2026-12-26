import { win32 } from 'node:path';
import { presentation } from '../session/presentation.js';

const hooks = new Set(['useState','useReducer','useEffect','useMemo','useRef','useContext']);

// Build display text from a small allowlist. Never serialize the view, its
// inputs, component props, identifiers, state, hook values or absolute paths.
function location(source) {
  if (typeof source?.fileName !== 'string') return '';
  const file = win32.basename(source.fileName); // Accept both path separators.
  const {lineNumber:line,columnNumber:column} = source;
  if (!/^[\w.-][\w .-]{0,55}\.[jt]sx?$/.test(file) ||
      !Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1) return '';
  return file+':'+line+':'+column;
}

export function inspectionReport({components,focusIndex,focusCount}) {
  const count = components.length;
  const focus = focusIndex < 0 ? 'No focus' : 'Focus '+(focusIndex+1)+' of '+focusCount;
  const summary = count+' component'+(count===1?'':'s')+' · '+focus;
  const tree = components.slice(0,32).map(component => {
    const {name,depth,hooks:list,source} = component;
    const label = typeof name==='string' && /^[A-Za-z_$][\w$]{0,47}$/.test(name) ? name : 'Anonymous';
    const calls = list.slice(0,8).filter(hook => hooks.has(hook));
    if (list.length > 8) calls.push('…');
    return {depth:Math.min(depth,12),label,calls,location:location(source)};
  });
  const note = count>32 ? '… '+(count-32)+' more' : count ? '' : 'This view has no function components.';
  return {summary,tree,note};
}

export function formatInspection({tree,note,motion}) {
  const lines = tree.map(({depth,label,calls,location}) =>
    '  '.repeat(depth)+[label,calls.join(' '),location].filter(Boolean).join('  '));
  if (note) lines.push(note);
  if (motion) {
    lines.push('Motion '+motion.mode+' · '+motion.fps+' fps');
    for (const [index,sample] of motion.timelines.entries()) {
      const {status,tracks,positionMs,skippedFrames,skippedMarkers,channelMs} = sample;
      lines.push('  Timeline '+(index+1)+' · '+status+' · '+Math.round(positionMs)+' ms · '+tracks+
        (tracks===1 ? ' track' : ' tracks')+' · '+skippedFrames+' skipped frames · '+skippedMarkers+' skipped markers');
      if (channelMs.length) lines.push('    Channels (µs) '+channelMs.map(ms=>(ms*1000).toFixed(1)).join(' '));
    }
  }
  return lines.join('\n');
}

// The host and its child views share one presentation. A new worker or
// terminal session gets a fresh observer. Each frame consumes its own report.
export function inspectSession(session) {
  let latest, owner, serial = 0;
  const tokens = new WeakMap(), commands = new Map();
  const output = presentation.get(session);
  output.releaseInspector = motion => {
    if (owner !== motion) return;
    owner = undefined;
    commands.clear();
  };
  output.onInspect = (snapshot,motion) => {
    owner = motion;
    latest = inspectionReport(snapshot);
    commands.clear();
    const controls = motion.controls();
    if (!controls.length) return;
    const timelines = motion.api.inspect().map((sample,index) => {
      const {player,command} = controls[index];
      if (!tokens.has(player)) tokens.set(player,++serial);
      const token = tokens.get(player);
      commands.set(token,command);
      return {token,...sample};
    });
    latest.motion = {mode:motion.api.mode,fps:motion.api.fps,timelines};
  };
  function consume() {
    const report = latest;
    latest = undefined;
    return report;
  }
  consume.control = ({token,action,ms}) => commands.get(token)?.(action,ms);
  return consume;
}
