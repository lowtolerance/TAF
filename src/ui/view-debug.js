// Per-view instrumentation for the private development host. Keep application
// objects, widget ids, keys and text out of the observer, even on failures.
const keys = new Set(['enter','tab','backtab','escape','backspace','delete','insert','paste','resize',
  'left','right','up','down','home','end','pageup','pagedown',
  'f1','f2','f3','f4','f5','f6','f7','f8','f9','f10','f11','f12']);
const actions = new Set(['press','release','wheel','move','cancel']);

function own(object, key) {
  return object && Object.getOwnPropertyDescriptor(object,key)?.value;
}

function identifier(name) {
  return typeof name === 'string' && /^[a-zA-Z_$][a-zA-Z_$0-9]{0,47}$/.test(name) &&
    name !== 'constructor' && name !== 'prototype' && name !== '__proto__';
}

// Select only explicitly named synthetic scalar data. Do not enumerate user
// objects, run accessors, follow prototype chains or retain props in the tree.
function select(row, selection, props, hooks) {
  for (const field of ['props','state']) {
    const list = own(selection,field);
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < 8; i++) {
      const key = own(list,i);
      let value;
      if (field === 'props') {
        if (!identifier(key) || /password|secret|token/i.test(key)) continue;
        value = own(props,key);
      } else {
        if (!Number.isSafeInteger(key) || key < 0 || key >= hooks.length) continue;
        value = hooks[key].cell?.value;
      }
      if (typeof value === 'boolean' || Number.isFinite(value)) (row[field] ??= {})[key] = value;
    }
  }
}

function include(row, x, y, right, bottom) {
  if (row.x !== undefined) {
    right = Math.max(right,row.x+row.w);
    bottom = Math.max(bottom,row.y+row.h);
    x = Math.min(x,row.x);
    y = Math.min(y,row.y);
  }
  row.x = x;
  row.y = y;
  row.w = right-x;
  row.h = bottom-y;
}

export function debugView(channel, options) {
  let values = own(options,'debugValues');

  function route(phase, node, detail) {
    const event = {phase, ...detail};
    if (node) {
      event.node = node.type;
      event.component = node.owner ?? -1;
    }
    channel.route(event);
  }

  function input(name, target, focus, pointer = false) {
    const known = pointer ? actions : keys;
    const input = known.has(name) ? name : !pointer && name === 'char' ? 'text' : 'other';
    route('input',target,{input,focus});
  }

  function begin(draft) {
    const rows = [], parents = [];
    draft.debug = {
      rows, parents,
      enter(parent, instance, props) {
        const index = rows.length;
        if (index >= 32) return -1;
        const name = identifier(instance.name) ? instance.name : 'Anonymous';
        const row = {index,name};
        parents.push(parent);
        rows.push(row);
        if (values && name === instance.name) select(row,own(values,name),props,instance.hooks);
        return index;
      },
    };
  }

  function commit(draft, mounted, active, order, motion) {
    const {rows,parents} = draft.debug;
    for (const node of mounted.values()) {
      // Controlled values may outlive the password field that collected them.
      if (node.props.password) values = undefined;
      const row = rows[node.owner];
      if (!row || !node.visible) continue;
      const {left,top,right,bottom} = node.area;
      if (left < right && top < bottom) include(row,left,top,right,bottom);
    }
    // Include descendants of transparent components without another layout.
    for (let i = rows.length-1; i >= 0; i--) {
      const row = rows[i], parent = rows[parents[i]];
      if (!values) {
        delete row.props;
        delete row.state;
      }
      if (parent && row.x !== undefined) include(parent,row.x,row.y,row.x+row.w,row.y+row.h);
    }
    let effects = 0;
    for (const {hooks} of draft.instances)
      for (const hook of hooks) if (hook.kind === 'useEffect') effects++;
    channel.view({components:rows, focus:order.indexOf(active), focusCount:order.length, effects,
      timelines:motion.api.inspect().slice(0,32)});
  }

  return {begin,commit,input,route};
}
