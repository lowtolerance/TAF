import { literal } from './literal.js';
import { createElement as h } from './node.js';

function name(value) {
  if (typeof value !== 'string' || !value.trim() || value !== literal(value))
    throw TypeError('Expected a nonempty, single-line panel identifier or label');
  return value;
}

function normalize({id, label, lines = [], actions = [], collapsed = false}) {
  if (typeof collapsed !== 'boolean' || !Array.isArray(lines) || !Array.isArray(actions))
    throw TypeError('Invalid panel content');
  const keys = new Set(), ids = new Set();
  const commands = actions.map(({id,label,key}) => {
    if (typeof key !== 'string' || !/^[a-z0-9]$/i.test(key))
      throw TypeError('Expected one letter or digit');
    key = key.toLowerCase();
    if (keys.has(key) || ids.has(id)) throw RangeError('Duplicate panel action');
    keys.add(key);
    ids.add(id);
    return Object.freeze({id:name(id),label:name(label),key});
  });
  return {id:name(id),label:name(label),collapsed,
    lines:Object.freeze(lines.map(value => literal(value))),
    actions:Object.freeze(commands)};
}

function body(panel) {
  return [...panel.lines, ...panel.actions.map(a => a.key.toUpperCase()+' '+a.label)];
}

function heading(panel) {
  return (panel.focused ? '> ' : '  ') + panel.label + (panel.collapsed ? ' (collapsed)' : '');
}

// One instance per view. Keep the last announced text separate from visual
// redraws so an animation never consumes (or repeats) an announcement.
export function createPanels(specs) {
  const data = new Map();
  for (const spec of specs) {
    const panel = normalize(spec);
    if (panel.id.startsWith('@')) throw TypeError('Panel IDs cannot start with @');
    if (data.has(panel.id)) throw RangeError('Duplicate panel');
    data.set(panel.id,panel);
  }
  if (!data.size) throw RangeError('At least one panel is required');
  const order = [...data.keys()], announced = new Map();
  let focused = order[0];
  const hidden = new Set();
  function visible() { return order.filter(id => !hidden.has(id)); }
  function setVisible(id, show) {
    get(id);
    if (typeof show !== 'boolean') throw TypeError('Expected boolean visibility');
    if (show) hidden.delete(id);
    else {
      if (!hidden.has(id) && visible().length === 1) throw RangeError('Keep one visible region');
      hidden.add(id);
      announced.delete(id);
      if (focused === id) focused = visible()[0];
    }
  }
  function get(id) {
    if (!data.has(id)) throw RangeError('Unknown panel');
    return data.get(id);
  }
  function update(id, patch) {
    const before = get(id);
    if (Object.hasOwn(patch,'id')) throw TypeError('Panel identity is fixed');
    data.set(id, normalize({...before, ...patch}));
  }
  function snapshot() {
    return visible().map(id => {
      const {label,collapsed,lines,actions} = get(id);
      return {id, role:'region', label, focused:id === focused, collapsed,
        lines:collapsed ? [] : lines, actions:collapsed ? [] : actions};
    });
  }
  return {
    get focused() { return focused; },
    setVisible,
    focus(id) {
      if (hidden.has(id)) throw RangeError('Hidden panel');
      focused = get(id).id;
    },
    next() {
      const ids = visible();
      focused = ids[(ids.indexOf(focused)+1)%ids.length];
    },
    toggle(id) { update(id,{collapsed:!get(id).collapsed}); },
    update, snapshot,
    command(key) {
      const panel = get(focused);
      if (!panel.collapsed && typeof key === 'string')
        return panel.actions.find(a => a.key === key.toLowerCase())?.id;
    },
    plain({changesOnly = false} = {}) {
      const output = [];
      for (const panel of snapshot()) {
        const text = [heading(panel),...body(panel)].join('\n');
        if (!changesOnly || announced.get(panel.id) !== text) output.push(text);
        announced.set(panel.id,text);
      }
      return output.join('\n');
    },
  };
}

// Let the existing box and column layout own clipping and cell widths.
export function panelTree(panel, bounds = {}) {
  return h('box',{...bounds,id:panel.id,title:heading(panel),fillInside:true},
    h('column',null,body(panel).map(line => h('text',{h:1,overflow:'clip'},line))));
}
