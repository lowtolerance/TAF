// Generated from ../packages/kit/navigation.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { message } from './messages.js';
function checkLabel(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 256)
        throw TypeError('Expected a nonempty label of at most 256 characters');
}
// Route the shortcut through the view's unhandled-key hook. An editor or
// another modal always gets first refusal. No second keyboard listener.
export function createMenuBar(groups, { shortcut = 'f10' } = {}) {
    if (!Array.isArray(groups) || !groups.length || groups.length > 32)
        throw RangeError('Expected 1 to 32 menu groups');
    if (typeof shortcut !== 'string' || !/^f([1-9]|1[0-2])$/.test(shortcut))
        throw TypeError('Expected f1 through f12');
    const menus = Array.from(groups, ({ label, commands }) => {
        checkLabel(label);
        return { label, commands };
    });
    let current = 0, open = false;
    function show(index) {
        current = (index + menus.length) % menus.length;
        open = true;
    }
    function onKey(event) {
        const { key } = event;
        if (event.defaultPrevented || key.ctrl || key.alt || key.shift)
            return false;
        if (key.name === shortcut || (open && key.name === 'escape'))
            open = !open;
        else if (open && (key.name === 'left' || key.name === 'right'))
            show(current + (key.name === 'left' ? -1 : 1));
        else
            return false;
        event.preventDefault();
        event.stopPropagation();
        return true;
    }
    function render({ id, locale, accessibleLabel = message(locale, 'kit.menu'), ...layout }) {
        function onHeading(event, index) {
            const { key } = event;
            if (event.defaultPrevented || key.ctrl || key.alt || !['down', 'left', 'right'].includes(key.name))
                return;
            event.preventDefault();
            event.stopPropagation();
            show(index + (key.name === 'down' ? 0 : key.name === 'left' ? -1 : 1));
        }
        if (!open)
            return (_jsx("row", { ...layout, id: id, h: 1, accessibleLabel: accessibleLabel + ' ' + shortcut.toUpperCase(), children: menus.map(({ label }, index) => _jsx("button", { id: id + ':group:' + index, label: label, onActivate: () => show(index), onKey: event => onHeading(event, index) })) }));
        const { label, commands } = menus[current];
        const entries = commands.list();
        const items = entries.map(entry => ({
            label: entry.key ? '[' + entry.key.toUpperCase() + '] ' + entry.label : entry.label,
            async action() {
                open = false;
                // Invoke by stable ID so the registry rechecks availability at use.
                await commands.invoke(entry.id);
            },
        }));
        items.push({ label: message(locale, 'kit.back'), action() { open = false; } });
        function onKeyCapture(event) {
            if (onKey(event))
                return;
            const { key } = event;
            if (event.defaultPrevented || key.name !== 'char' || key.ctrl || key.alt || !key.ch)
                return;
            const index = entries.findIndex(item => item.key === key.ch.toLowerCase());
            if (index < 0)
                return;
            event.preventDefault();
            event.stopPropagation();
            return items[index].action();
        }
        return (_jsxs("column", { ...layout, id: id, modal: true, onKeyCapture: onKeyCapture, children: [_jsx("status", { label: label + '   ' + message(locale, 'kit.menuHint') }), _jsx("menu", { id: id + ':commands:' + current, accessibleLabel: label, items: items, h: Math.min(8, items.length) })] }));
    }
    return Object.freeze({ onKey, render, get open() { return open; } });
}
export function MenuBar({ bar, ...props }) {
    return bar.render(props);
}
export { createTreeView, TreeView } from '@lowtolerance/taf';
