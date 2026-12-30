import { composeTransition } from './transition.js';
import { region, surfaceFrame } from './layout.js';

function content({area, props, type}) {
  const inset = (props.padding ?? 0) + (type === 'box' ? 1 : 0);
  return region(area, {x:inset, y:inset,
    w:Math.max(0,area.w-2*inset), h:Math.max(0,area.h-2*inset)});
}

// Reclip the logical rectangle, since moving an ancestor can expose cells that
// were outside the original viewport. Flow children keep their allocated slot.
function place(node, root, effect) {
  const {parent, props, area:{x,y,w,h}} = node;
  let clip = parent ? content(parent) : root;
  let left = x - clip.x + (parent?.displacement?.x ?? 0);
  let top = y - clip.y + (parent?.displacement?.y ?? 0);
  if (parent && parent.type !== 'box' && parent.type !== 'layer') {
    const dx = props.x ?? 0, dy = props.y ?? 0;
    clip = region(clip,{x:left-dx, y:top-dy, w,h});
    left = dx;
    top = dy;
  }

  let a = region(clip,{x:left+(effect?.x ?? 0), y:top+(effect?.y ?? 0), w,h});
  const rows = Math.round(h * (effect?.wipeDown ?? effect?.slideDown ?? 1));
  // Without two snapshots a dissolve degrades to a clipped reveal.
  const shown = Math.round(w * (effect?.wipe ?? effect?.slide ?? effect?.cut ?? effect?.dissolve ?? 1));
  // Keep the destination as an input barrier on either axis.
  if (rows < h) {
    node.transitionBounds = a;
    if (effect.slideDown !== undefined) a = region(a,{y:rows-h,w,h});
    else a = {...a, bottom:Math.min(a.bottom,a.y+rows)};
  } else if (shown < w) {
    node.transitionBounds = a;
    if (effect.slide !== undefined) a = region(a,{x:shown-w, w,h});
    else a = {...a, right:Math.min(a.right,a.x+shown)};
  }
  node.restArea = node.area;
  node.area = a;
  node.visible = a.left < a.right && a.top < a.bottom;
  if (node.children) node.displacement = {x:a.x-x, y:a.y-y};
}

// Each layout owns fresh nodes and props. Keep the active control and all its
// ancestors at their destination so keyboard focus and the caret stay visible.
export function applyMotion({nodes,root}, effects, focused, budget, limit) {
  if (!effects.size) return;
  const fixed = focused ? new Set() : undefined;
  for (let node = focused; node; node = node.parent) fixed.add(node);
  for (const node of nodes) {
    const effect = effects.get(node.id);
    if (effect) {
      const {props} = node;
      if (effect.fg !== undefined) props.fg = effect.fg;
      if (effect.bg !== undefined) props.bg = effect.bg;
      if (effect.frame !== undefined) {
        if (node.type !== 'surface' || !Array.isArray(props.frames))
          throw new TypeError('Frame tracks require a surface with frames');
        if (!Object.hasOwn(props.frames,effect.frame)) throw new RangeError('Invalid sprite frame index');
        props.frame = surfaceFrame({...props,frame:props.frames[effect.frame]});
      }
      const {owner,transition} = effect;
      if (transition && effect[transition] < 1 && node.type === 'surface' &&
          props.outgoingFrame && node.visible && !fixed?.has(node)) {
        const prior = owner.previous?.get(node.id) ?? props.outgoingFrame;
        const {cols,rows} = surfaceFrame({frame:prior,children:[]});
        const size = props.frame.cols*props.frame.rows;
        // A resize or overload settles this target for the entire revision.
        // Reintroducing the outgoing scene later would flash stale content.
        if (owner.cuts?.has(node.id) || budget.cells+size > limit ||
            cols !== props.frame.cols || rows !== props.frame.rows) {
          budget.cuts++;
          (owner.cuts ??= new Set()).add(node.id);
          owner.previous?.delete(node.id);
        } else {
          budget.cells += size;
          props.frame = composeTransition(prior,props.frame,effect[transition],{transition,seed:effect.seed});
          if (props.continueTransition) (owner.last ??= new Map()).set(node.id,props.frame);
        }
        // Keep simultaneous position tracks. The frame owns the reveal.
        effect[transition] = 1;
      }
    }
    if (fixed?.has(node)) continue;
    if (node.parent?.displacement || effect?.x || effect?.y ||
        effect?.wipe < 1 || effect?.slide < 1 || effect?.wipeDown < 1 ||
        effect?.slideDown < 1 || effect?.cut < 1 || effect?.dissolve < 1)
      place(node,root,effect);
  }
}
