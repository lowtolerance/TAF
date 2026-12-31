// Marks the Surface drawn by Bitmap. The view compares the painted cells
// with the marker, so a transition can never be mistaken for the image.
export const bitmapSource = Symbol('bitmap source');

// Effects belong to the cells. An image under any of them stays half blocks.
function untouched(node) {
  const marker = node.props[bitmapSource];
  if (!marker || node.props.frame !== marker.cells || node.props.mask || node.props.transparentSpaces) return;
  for (let n=node;n;n=n.parent) {
    const {opacity=1,blend='normal',palette} = n.props;
    if (opacity !== 1 || blend !== 'normal' || palette) return;
  }
  return marker;
}

const empty = new Set(['row','column','stack','container','form','layer']);

// An exclusive image replaces the whole display. Allow it only if this frame
// would show nothing else: full screen, opaque, with no later visible paint.
export function exclusiveBitmap({nodes,paintNodes=nodes},{cols,rows}) {
  for (let i=paintNodes.length-1;i>=0;i--) {
    const node = paintNodes[i];
    if (!node.visible || empty.has(node.type)) continue;
    const marker = untouched(node), {area} = node;
    if (!marker || area.x || area.y || area.w !== cols || area.h !== rows ||
        area.left || area.top || area.right !== cols || area.bottom !== rows) return;
    return marker.frame;
  }
}

const maxRegions = 16;
/** Every image in this frame that a page could show as pixels, in paint order. */
export function visibleBitmaps({nodes,paintNodes=nodes}) {
  const images = [];
  for (const node of paintNodes) {
    const marker = node.visible && untouched(node), {area} = node;
    if (marker && area.left < area.right && area.top < area.bottom) images.push({marker,area:{...area}});
  }
  return images.slice(-maxRegions);
}
