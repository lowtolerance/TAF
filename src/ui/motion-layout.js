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
  if (parent && parent.type !== 'box') {
    const dx = props.x ?? 0, dy = props.y ?? 0;
    clip = region(clip,{x:left-dx, y:top-dy, w,h});
    left = dx;
    top = dy;
  }

  let a = region(clip,{x:left+(effect?.x ?? 0), y:top+(effect?.y ?? 0), w,h});
  const shown = Math.round(w * (effect?.wipe ?? effect?.slide ?? effect?.cut ?? 1));
  if (shown < w) {
    // Keep the destination as an input barrier while earlier layers show through.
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
  const fixed = new Set();
  for (let node = focused; node; node = node.parent) fixed.add(node);
  for (const node of nodes) {
    let effect = effects.get(node.id);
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
      if (node.type === 'surface' && props.outgoingFrame && node.visible && !fixed.has(node)) {
        const {wipe, slide, cut, ...rest} = effect;
        const progress = wipe ?? slide ?? cut;
        if (progress !== undefined && progress < 1) {
          const transition = slide !== undefined ? 'slide' : cut !== undefined ? 'cut' : 'wipe';
          const owner = props.continueTransition ? effect.owner : undefined;
          const prior = owner?.previous?.get(node.id);
          // Compose at most a viewport per draw. Excess layers cut straight
          // to their destination without allocating an intermediate frame.
          const size = props.frame.cols*props.frame.rows;
          if (budget.cells+size > limit) budget.cuts++;
          else {
            budget.cells += size;
            props.frame = composeTransition(prior ?? props.outgoingFrame,props.frame,progress,{transition});
            if (owner) (owner.last ??= new Map()).set(node.id,props.frame);
          }
          effect = rest;
        }
      }
    }
    if (fixed.has(node)) continue;
    if (node.parent?.displacement || effect?.x || effect?.y ||
        effect?.wipe < 1 || effect?.slide < 1 || effect?.cut < 1)
      place(node,root,effect);
  }
}
