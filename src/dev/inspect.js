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

export function formatInspection({tree,note}) {
  const lines = tree.map(({depth,label,calls,location}) =>
    '  '.repeat(depth)+[label,calls.join(' '),location].filter(Boolean).join('  '));
  if (note) lines.push(note);
  return lines.join('\n');
}

// The host and its child views share one presentation. A new worker or
// terminal session gets a fresh observer. Each frame consumes its own report.
export function inspectSession(session) {
  let latest;
  presentation.get(session).onInspect = snapshot => { latest = inspectionReport(snapshot); };
  return () => {
    const report = latest;
    latest = undefined;
    return report;
  };
}
