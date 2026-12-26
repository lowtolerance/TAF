// Generated from ../packages/kit/split.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { message } from './messages.js';
import { Column, Row, Surface } from '@lowtolerance/taf';
import { Screen, REVERSE } from '@lowtolerance/taf/term/screen';
const integer = n => Number.isSafeInteger(n) && n >= 1;
// A controlled divider. The press cell never moves during capture. Even a
// client that reports only the two endpoints can make the same adjustment.
export function SplitPane({ id, w, h, axis = 'columns', size, minFirst = 1, minSecond = 1, children, onResize, locale, accessibleLabel = message(locale, 'kit.divider'), focused, disabled, x, y }) {
    const across = axis === 'columns';
    const available = (across ? w : h) - 1;
    if (!['columns', 'rows'].includes(axis) || !integer(w) || w > 300 || !integer(h) || h > 120 ||
        available < 2 || !integer(size) || !integer(minFirst) || !integer(minSecond))
        throw RangeError('Invalid split pane dimensions');
    if (typeof id !== 'string' || !id || !Array.isArray(children) || children.length !== 2 ||
        typeof onResize !== 'function')
        throw TypeError('Expected a divider id, two panes and onResize');
    const fits = minFirst + minSecond <= available;
    const low = fits ? minFirst : 1;
    const high = available - (fits ? minSecond : 1);
    const clamp = n => Math.min(high, Math.max(low, n));
    const first = clamp(size);
    function resize(n) {
        const next = clamp(n);
        if (next !== first)
            return onResize(next);
    }
    const back = across ? 'left' : 'up', forward = across ? 'right' : 'down';
    function key(e) {
        const { name, shift, alt, ctrl } = e.key;
        if (e.defaultPrevented || alt || ctrl || ![back, forward, 'home', 'end'].includes(name))
            return;
        e.preventDefault();
        e.stopPropagation();
        const step = shift ? 5 : 1;
        return resize(name === 'home' ? low : name === 'end' ? high : first + (name === back ? -step : step));
    }
    function drag(e) {
        if (e.action === 'end')
            return resize(first + (across ? e.col - e.startCol : e.row - e.startRow));
    }
    function pane(child, extent) {
        const bounds = across ? { w: extent, h } : { w, h: extent };
        return _jsx(Column, { ...bounds, children: typeof child === 'function' ? child(bounds) : child });
    }
    const Stack = across ? Row : Column;
    const frame = new Screen(across ? 1 : w, across ? h : 1);
    const ink = { at: focused === id ? REVERSE : 0 };
    frame.fill(0, 0, frame.cols, frame.rows, across ? '│' : '─', ink);
    frame.set(Math.floor(frame.cols / 2), Math.floor(frame.rows / 2), '╬', -1, -1, ink.at);
    return (_jsxs(Stack, { w: w, h: h, x: x, y: y, disabled: disabled, children: [pane(children[0], first), _jsx(Surface, { id: id, focusable: true, frame: frame, onKey: key, onDrag: drag, describe: () => message(locale, 'kit.' + axis, { label: accessibleLabel, size: first }) }), pane(children[1], available - first)] }));
}
