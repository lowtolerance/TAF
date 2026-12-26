// Private metadata on an ordinary row/column. Each group only indexes eligible
// stops from this mount. Carry IDs across redraws, never previous nodes or handlers.
export const groupKey = Symbol('FocusScope');

export function bindGroup(node, old) {
  const parent = node.scope === node ? undefined : node.parent?.focusGroup;
  const arrows = node.props[groupKey];
  if (arrows) {
    const previous = old?.scope?.id === node.scope?.id && old?.props[groupKey] ? old.focusGroup : undefined;
    node.focusGroup = {id:node.id, parent, arrows, stops:[], last:previous?.last};
  } else if (parent) node.focusGroup = parent;
}

export function groupEntry(node) {
  const group = node?.focusGroup;
  if (!group || group.id !== node.id) return;
  return group.stops.find(stop => stop.id === group.last) ??
    group.stops.find(stop => stop.props.autoFocus === true) ?? group.stops[0];
}

export function arrowTarget(active, key) {
  const group = active?.focusGroup;
  if (!group || group.stops.length < 2 || key.ctrl || key.shift || key.alt) return;
  const {arrows, stops} = group;
  const {name} = key;
  if (!(arrows === 'horizontal' && (name === 'left' || name === 'right')) &&
      !(arrows === 'vertical' && (name === 'up' || name === 'down'))) return;
  const step = name === 'left' || name === 'up' ? -1 : 1;
  return stops[(stops.indexOf(active) + step + stops.length) % stops.length];
}
