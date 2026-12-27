// Generated from ../packages/kit/actions.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Column, CommandBar } from '@lowtolerance/taf';
import { SplitPane } from './split.js';
export function ActionStrip(props) {
    return CommandBar({ ...props, showKeys: false });
}
const positive = n => Number.isSafeInteger(n) && n > 0;
// The host remembers only the requested trailing width. A temporary clamp or
// collapse does not overwrite it. Do not call a collapsed rail's producer.
export function RailPane({ id, w, h, open, size, minMain, minRail, minHeight = 1, onResize, focused, accessibleLabel, locale, children }) {
    if (![w, h, size, minMain, minRail, minHeight].every(positive) || w > 300 || h > 120)
        throw RangeError('Invalid rail dimensions');
    if (typeof id !== 'string' || !id || id.startsWith('@') ||
        typeof open !== 'boolean' || typeof onResize !== 'function' ||
        !Array.isArray(children) || children.length !== 2 || !children.every(fn => typeof fn === 'function'))
        throw TypeError('Expected a divider id, open state, onResize and two pane renderers');
    const [primary, rail] = children;
    if (!open || w < minMain + 1 + minRail || h < minHeight)
        return _jsx(Column, { w: w, h: h, children: primary({ w, h, paired: false }) });
    return _jsxs(SplitPane, { id: id, w: w, h: h, size: Math.max(minMain, w - 1 - size), minFirst: minMain, minSecond: minRail, locale: locale, focused: focused, accessibleLabel: accessibleLabel, onResize: first => onResize(w - 1 - first), children: [bounds => primary({ ...bounds, paired: true }), rail] });
}
