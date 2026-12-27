import { pointerPart, pointerCommand, scrollWidget } from './pointer-widget.js';

// Paint order is also stacking order. Each modal starts a new input scope,
// even when fully clipped or disabled. Never fall through to the background.
export function scopeFrame(nodes) {
  let modal;
  for (const node of nodes) {
    if (!node.hidden && node.props.modal === true) {
      if (!node.props.id || !['box','layer','form','row','column','stack','container'].includes(node.type))
        throw TypeError('Expected a modal container with a stable id');
      modal = node;
      node.scope = node;
    } else node.scope = node.parent?.scope;
  }
  return modal;
}

export function parentInScope(node) {
  return node.scope === node ? undefined : node.parent;
}

export async function scroll(target, deltaRows, focused, stopped, trace) {
  const result = scrollWidget(target, deltaRows, focused);
  if (result === true) trace?.('widget',target);
  if (result) return result;
  for (let node = target; node; node = parentInScope(node)) {
    const handler = node.props.onScroll;
    if (handler) {
      trace?.('scroll',node);
      if (await handler({target:target.id, currentTarget:node.id, deltaRows}) === true) return true;
    }
    if (stopped) break;
  }
  return false;
}

function valid(e) {
  return e?.kind === 'pointer' && Number.isSafeInteger(e.col) && e.col >= 0 &&
    Number.isSafeInteger(e.row) && e.row >= 0 &&
    typeof e.ctrl === 'boolean' && typeof e.alt === 'boolean' && typeof e.shift === 'boolean' &&
    (e.action === 'wheel' ? e.button === null && (e.deltaRows === -1 || e.deltaRows === 1)
      : ['press','release','move','cancel'].includes(e.action) && e.button === 0 && e.deltaRows === 0);
}

function sameBounds(a, b) {
  return a === b || (a && b && a.left === b.left && a.right === b.right &&
    a.top === b.top && a.bottom === b.bottom);
}

function contains(a, col, row) {
  return a && col >= a.left && col < a.right && row >= a.top && row < a.bottom;
}

// A reveal on a decorative node occludes its entire destination even when
// partly hidden. It cannot change a hit until a control or handler can see it.
function decorative(node) {
  for (; node; node = parentInScope(node)) {
    if (node.stop || node.widget || node.pointerCols || node.props.onScroll ||
        node.props.onKey || node.props.onKeyCapture) return false;
  }
  return true;
}

function sameRegion(a, b, atRest = false) {
  if (!b || a.id !== b.id || a.type !== b.type || a.disabled !== b.disabled ||
      a.scope?.id !== b.scope?.id || a.parent?.id !== b.parent?.id || a.stop !== b.stop)
    return false;
  if (a.props.pointerEvents !== b.props.pointerEvents) return false;
  if (a.pointerCols !== b.pointerCols || a.pointerRows !== b.pointerRows ||
      !!a.props.onDrag !== !!b.props.onDrag || !!a.props.onPointer !== !!b.props.onPointer) return false;
  // A reorder or viewport change may place a different command in the same cell.
  if (a.itemTop !== b.itemTop || a.firstColumn !== b.firstColumn || a.header !== b.header ||
      (a.interactive && a.label !== b.label) || a.items?.length !== b.items?.length) return false;
  if ((a.type==='input' || a.type==='editor') &&
      (a.state.units?.encoding!==b.state.units?.encoding || a.props.password!==b.props.password ||
       a.inputStart!==b.inputStart || a.state.value!==b.state.value)) return false;
  if (a.items) {
    const count = a.type === 'tabs' ? a.area.right-a.area.left : a.area.bottom-a.area.top;
    for (let i = a.itemTop; i < a.itemTop+count && i < a.items.length; i++) {
      if (a.props.itemKeys?.[i] !== b.props.itemKeys?.[i] || a.items[i].text !== b.items[i].text || a.items[i].disabled !== b.items[i].disabled) return false;
    }
  }
  if (a.type === 'table') {
    if (a.props.rows.length !== b.props.rows.length || a.columns.length !== b.columns.length || a.columns.some((c,i) =>
      c.size !== b.columns[i].size || c.key !== b.columns[i].key || c.sortable !== b.columns[i].sortable)) return false;
    for (let i = a.itemTop; i < a.itemTop+a.page; i++) {
      if (a.paintedOrder?.[i] !== b.paintedOrder?.[i]) return false;
      const index=a.paintedOrder?.[i] ?? i;
      if (a.props.gridKeys?.[index] !== b.props.gridKeys?.[index]) return false;
    }
  }
  if (!atRest && (a.transitionBounds || b.transitionBounds) && decorative(a) && decorative(b))
    return sameBounds(a.transitionBounds ?? a.area,b.transitionBounds ?? b.area);
  const x = (atRest && a.restArea) || a.area, y = (atRest && b.restArea) || b.area;
  return sameBounds(x,y) && (atRest || sameBounds(a.transitionBounds,b.transitionBounds)) &&
    x.x === y.x && x.y === y.y && x.w === y.w && x.h === y.h;
}

export function pointerRouter(trace) {
  let nodes = [], revision = 0, held, scope, screen, cols, rows, dragEnabled = false;

  function invalidate() {
    revision++;
    held = screen = undefined;
    dragEnabled = false;
  }

  function dispose() {
    invalidate();
    nodes = [];
    scope = undefined;
  }

  function mount(painted, surface, modal) {
    if (screen !== surface || cols !== surface.cols || rows !== surface.rows || modal?.id !== scope?.id) {
      invalidate();
    } else if (nodes.length !== painted.length || painted.some((node,i) => !sameRegion(node,nodes[i]))) {
      // Still reject old reports. An unrelated animation may change the
      // revision between a valid press and a fresh release on a fixed button.
      revision++;
      if (held?.capture) {
        // A sibling may scroll on blur. The captured source must still have
        // the same bounds and own the press cell. Old revisions stay stale.
        const next = painted.find(node => node.id === held.id);
        if (!next || !sameRegion(next,hit(held.col,held.row))) held = undefined;
      } else if (held && (nodes.length !== painted.length ||
          painted.some((node,i) => !sameRegion(node,nodes[i]) &&
            (node.id === held.id || !sameRegion(node,nodes[i],true))))) held = undefined;
    }
    screen = surface;
    cols = screen.cols;
    rows = screen.rows;
    nodes = painted;
    scope = modal;
    dragEnabled = nodes.some(n => n.pointerCols && n.props.onDrag && n.visible &&
      n.scope === scope && !n.disabled);
    if (held && hit(held.col,held.row)?.id !== held.hitId) held = undefined;
  }

  function hit(col, row) {
    for (let i = nodes.length-1; i >= 0; i--) {
      const node = nodes[i];
      if (node.type==='surface' && node.props.pointerEvents==='none') continue;
      if (!contains(node.area,col,row)) {
        if (contains(node.transitionBounds,col,row)) return;
        continue;
      }
      // Empty space between children of a borderless group is transparent.
      if (node.type==='layer' && !node.disabled && !node.props.modal && !node.stop && !node.props.onScroll) continue;
      // Disabled regions and opaque overlays occlude controls painted earlier.
      return node.scope === scope && !node.disabled ? node : undefined;
    }
  }

  // Re-hit the press cell on the latest mounted tree, never the node under
  // the moving pointer. A redraw can replace the callback without changing
  // its surface, and a coalesced or click-only client may send just an end.
  async function drag(press, event) {
    const source = hit(press.col,press.row);
    if (source?.id !== press.id || !source.props.onDrag) return false;
    trace?.('pointer',source);
    const {col, row, shift, alt, ctrl} = event;
    const x = source.area.x, y = source.area.y;
    const move = event.action === 'move';
    const previous = press.drag;
    if (move) held = press;
    if (move && col === (previous?.screenCol ?? press.col) && row === (previous?.screenRow ?? press.row))
      return true;
    const detail = Object.freeze({
      type:'drag', target:press.id, action:move ? 'move' : 'end', button:0,
      startCol:press.col-x, startRow:press.row-y,
      previousCol:previous?.col ?? press.col-x, previousRow:previous?.row ?? press.row-y,
      col:col-x, row:row-y, screenCol:col, screenRow:row, shift, alt, ctrl,
    });
    press.drag = detail;
    try { await source.props.onDrag(detail); }
    catch (error) { held = undefined; throw error; }
    return true;
  }

  async function dispatch(event, active, focus, perform) {
    const press = held;
    held = undefined;
    if (!screen || screen.cols !== cols || screen.rows !== rows ||
        !valid(event) || event.revision !== revision || event.col >= cols || event.row >= rows) return false;
    const {action, col, row, deltaRows, revision:stamp} = event;
    if (action === 'cancel') return !!press;
    if (press?.capture && (action === 'move' || (action === 'release' &&
        (press.drag || col !== press.col || row !== press.row)))) return drag(press,event);
    // Button motion is enabled per view. It must not cancel a normal click
    // on a different widget just because a draggable surface is also visible.
    if (action === 'move') {
      held = press;
      return false;
    }
    let target = hit(col,row);
    const hitId = target?.id;
    if (!target) return false;
    if (target.pointerCols) {
      // Use the logical origin, even when an ancestor clips the first cells.
      const x = col - target.area.x, y = row - target.area.y;
      if (x >= target.pointerCols || y >= target.pointerRows) return false;
      trace?.('pointer',target);
      if (action === 'press') {
        if (target.stop && (!focus(hitId) || stamp !== revision)) return false;
        held = {id:hitId, hitId, col, row, capture:!!target.props.onDrag};
        return true;
      }
      if (action === 'release' && (press?.id !== hitId || press.col !== col || press.row !== row))
        return false;
      if (!target.props.onPointer)
        return action === 'wheel' ? scroll(target,deltaRows,target === active,false,trace) : true;
      // A custom surface handles the gesture directly. Synthesizing a key
      // here would run the application's keyboard shortcut a second time.
      const handled = await target.props.onPointer({
        type:'pointer', target:hitId, action:action === 'wheel' ? 'wheel' : 'click',
        col:x, row:y, screenCol:col, screenRow:row,
        button:event.button, deltaRows, shift:event.shift, alt:event.alt, ctrl:event.ctrl,
      });
      if (handled !== false) return true;
      return action === 'wheel' && stamp === revision && scroll(target,deltaRows,target === active,false,trace);
    }
    if (action === 'wheel') {
      trace?.('pointer',target);
      return perform(target, {key:{name:deltaRows < 0 ? 'up' : 'down'}, deltaRows, wheel:true},stamp);
    }

    while (target && !target.stop) {
      if (target.widget) return false;
      target = parentInScope(target);
    }
    if (!target) return false;
    const part = pointerPart(target, col, row);
    if (part === undefined) return false;
    trace?.('pointer',target);
    if (action === 'press') {
      if (!focus(target.id) || stamp !== revision) return false;
      // Place the caret before a focus redraw can shift the visible text.
      if (target.type === 'input' || target.type === 'editor')
        return perform(target, pointerCommand(target,part,col,row),stamp);
      held = {id:target.id, hitId, part, col, row};
      return true;
    }
    if (active !== target || press?.id !== target.id || press.part !== part) return false;
    return perform(target, pointerCommand(target,part,col,row),stamp);
  }

  return {mount, dispatch, invalidate, dispose, cancel() { held = undefined; },
    get pressed() { return !!held; },
    get dragEnabled() { return dragEnabled; },
    get drag() { return held?.drag; },
    get revision() { return revision; }};
}
