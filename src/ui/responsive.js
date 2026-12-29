// A query always reads a finished allocation. Names are local to the nearest
// explicit set of definitions and are evaluated in declaration order.
export const defaultBreakpoints = Object.freeze({
  compact:Object.freeze({maxCols:79}),
  standard:Object.freeze({minCols:80,maxCols:119}),
  wide:Object.freeze({minCols:120}),
});

function integer(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw RangeError('Expected non-negative cell dimensions');
  return value;
}

export function matchesSize({cols,rows}, query) {
  integer(cols);
  integer(rows);
  if (!query || typeof query !== 'object' || Array.isArray(query) ||
      Object.keys(query).some(k => !['minCols','maxCols','minRows','maxRows'].includes(k)))
    throw TypeError('Invalid size query');
  const {minCols=0,maxCols=Number.MAX_SAFE_INTEGER,minRows=0,maxRows=Number.MAX_SAFE_INTEGER} = query;
  if (integer(minCols)>integer(maxCols) || integer(minRows)>integer(maxRows))
    throw RangeError('Inverted size query');
  return cols>=minCols && cols<=maxCols && rows>=minRows && rows<=maxRows;
}

const compact = Object.freeze(['compact']);
const standard = Object.freeze(['standard']);
const wide = Object.freeze(['wide']);

function matchesBreakpoint(size, rule, client) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule) || !Object.hasOwn(rule,'client'))
    return matchesSize(size,rule);
  const {client:conditions,...dimensions} = rule;
  let match = matchesSize(size,dimensions);
  if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions))
    throw TypeError('Expected client conditions');
  for (const [key,value] of Object.entries(conditions)) {
    if (key === 'color') {
      if (![16,256,'truecolor'].includes(value)) throw TypeError('Invalid client color');
    } else if (!['pointer','drag','plain','reducedMotion','keyPhases','constrained'].includes(key) ||
        typeof value !== 'boolean') throw TypeError('Invalid client condition: '+key);
    if (client[key] !== value) match = false;
  }
  return match;
}

export function geometry(cols,rows,definitions=defaultBreakpoints,client={}) {
  if (definitions===defaultBreakpoints)
    return Object.freeze({cols,rows,active:cols<80 ? compact : cols<120 ? standard : wide});
  if (!definitions || typeof definitions !== 'object' || Array.isArray(definitions))
    throw TypeError('Expected breakpoints');
  const names = Object.keys(definitions);
  if (names.length>32) throw RangeError('Too many breakpoints');
  const size = {cols,rows};
  const active = names.filter(name => {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(name)) throw TypeError('Invalid breakpoint name');
    return matchesBreakpoint(size,definitions[name],client);
  });
  return Object.freeze({cols,rows,active:Object.freeze(active)});
}

const overrides = new Set(['w','h','x','y','zIndex','grow','shrink','priority','minW','maxW','minH','maxH',
  'hidden','center','padding','gap','align','justify','direction','wrap','overflow','fg','bg','at']);

export function adapt(props, scope) {
  const rules = props.responsive;
  if (rules === undefined) return props;
  if (!rules || typeof rules !== 'object' || Array.isArray(rules))
    throw TypeError('Expected responsive properties');
  for (const [name,patch] of Object.entries(rules)) {
    if (!Object.hasOwn(scope.definitions,name)) throw RangeError('Unknown breakpoint: '+name);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
        Object.keys(patch).some(k => !overrides.has(k))) throw TypeError('Invalid responsive property');
  }
  // normalize() already copied these props. Never rewrite application-owned JSX.
  for (const name of scope.size.active) if (Object.hasOwn(rules,name)) Object.assign(props,rules[name]);
  return props;
}

// Only exposed through a requested inspector snapshot. No labels, values,
// handlers, keys or widget IDs escape the owning view.
export function inspectGeometry(nodes) {
  const layout = [];
  for (const node of nodes) {
    if (!node.inspectSize || node.hidden) continue;
    const {x,y,w,h,left,right,top,bottom} = node.restArea ?? node.area;
    const overflowX = right-left<w || node.contentW>w;
    const overflowY = bottom-top<h || node.contentH>h;
    if (node.type!=='container' && node.type!=='stack' && node.type!=='layer' && !node.props.responsive &&
        !node.props.wrap && !overflowX && !overflowY) continue;
    layout.push({type:node.type,x,y,w,h,active:[...node.inspectSize.active],overflowX,overflowY});
    if (layout.length===128) break;
  }
  return layout;
}
