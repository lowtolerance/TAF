// Generated from ../packages/kit/actions.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Column, Container, FocusScope } from '@lowtolerance/taf';
import { strWidth } from '@lowtolerance/taf/term/width';
import { SplitPane } from './split.js';
// A button paints "[ " and " ]". Match the core widget's display metric.
// Keep registry order in the view and focus order, even for priority actions.
const width = label => strWidth(label) + 4;
export function ActionStrip({ id, commands, keep = [], onMore, moreLabel = 'More', disabled, w, x, y }) {
    if (typeof id !== 'string' || !id || id.startsWith('@') ||
        typeof commands?.list !== 'function' || typeof commands.invoke !== 'function' ||
        !Array.isArray(keep) || typeof onMore !== 'function' ||
        typeof moreLabel !== 'string' || !moreLabel.trim() || moreLabel.length > 128)
        throw TypeError('Expected an action strip id, commands, priority ids, More label and onMore');
    const entries = commands.list();
    const pinned = new Set(keep);
    return _jsx(Container, { w: w, h: 1, x: x, y: y, disabled: disabled, children: ({ cols }) => {
            const all = entries.reduce((n, entry) => n + width(entry.label), 0) <= cols;
            const more = width(moreLabel) <= cols ? moreLabel : '+';
            let free = cols - (all ? 0 : width(more));
            const visible = new Set();
            for (const priority of [true, false]) {
                for (const entry of entries) {
                    if (pinned.has(entry.id) !== priority)
                        continue;
                    const cells = width(entry.label);
                    if (cells > free)
                        continue;
                    free -= cells;
                    visible.add(entry.id);
                }
            }
            // The first fallback stop opens the full list and performs no command.
            // Keeping hidden buttons mounted lets the core restore focus after a
            // transient resize. Revoked commands leave the tree entirely.
            return _jsxs(FocusScope, { id: id, as: "row", arrows: "horizontal", h: 1, w: cols, children: [_jsx(Button, { id: id + '/more', hidden: all || cols < width(more), accessibleLabel: moreLabel, onActivate: () => onMore(), children: more }), entries.map(entry => _jsx(Button, { id: id + '/' + entry.id, hidden: !visible.has(entry.id), onActivate: async () => { await commands.invoke(entry.id); }, children: entry.label }, entry.id))] });
        } });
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
