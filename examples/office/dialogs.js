// Generated from office/dialogs.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
// Small dialogs over a dimmed screen: a searchable list, a form and a choice.
import { Column, Input, Panel, Row, Button, runView } from '@lowtolerance/taf';
import { Screen, isRGB, lerpColor } from '@lowtolerance/taf/term/screen';
import { strWidth } from '@lowtolerance/taf/term/width';
import { cut } from './flow.js';
import { roles } from './theme.js';
const fit = (text, width) => strWidth(text) > width ? cut(text, width) : text;
function dim(screen, colors) {
    for (let i = 0; i < screen.ch.length; i++) {
        screen.fg[i] = isRGB(screen.fg[i]) ? lerpColor(screen.fg[i], colors.bar, 0.55) : colors.dim;
        screen.bg[i] = isRGB(screen.bg[i]) ? lerpColor(screen.bg[i], colors.bar, 0.45) : colors.bar;
    }
}
const open = (ui, colors, view, options) => ui.push(child => {
    dim(child.screen, colors);
    return runView(child, view, { clear: false, pointer: true, theme: roles(colors), ...options,
        onResize() { child.screen.clear({ bg: colors.bar }); } });
});
/** Every word of the query must appear. Earlier and whole-word matches come first. */
export function search(items, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length)
        return items;
    return items.map((item, i) => {
        const text = `${item.label} ${item.words ?? ''} ${item.detail ?? ''}`.toLowerCase();
        let score = 0;
        for (const word of words) {
            const at = text.indexOf(word);
            if (at < 0)
                return;
            score += (at && /\w/.test(text[at - 1]) ? 40 : 0) + Math.min(30, at);
        }
        return { item, score: score * 1000 + i };
    }).filter(Boolean).sort((a, b) => a.score - b.score).map(({ item }) => item);
}
/** Choose from a list. Resolves to the item, or undefined on Escape. */
export function pick(ui, colors, { title, items, placeholder = 'Type to search', selected = 0, empty = 'Nothing matches', free }) {
    let query = '', at = Math.max(0, selected), top = 0;
    return open(ui, colors, ({ cols, rows, exit }) => {
        const list = search(items, query), width = Math.min(cols - 2, 72), inner = width - 4;
        const page = Math.max(1, Math.min(rows - 8, 14, items.length || 1));
        at = Math.max(0, Math.min(list.length - 1, at));
        top = Math.max(at - page + 1, Math.min(top, at, Math.max(0, list.length - page)));
        const frame = new Screen(Math.max(1, inner), page);
        frame.clear({ bg: colors.raised });
        if (!list.length)
            frame.put(1, 0, free && query ? free(query).label : empty, { fg: free && query ? colors.head : colors.dim, bg: colors.raised });
        list.slice(top, top + page).forEach((item, y) => {
            const on = top + y === at, bg = on ? colors.accent : colors.raised, side = item.key ?? item.detail ?? '';
            const right = fit(side, Math.floor(inner / 2));
            if (on)
                frame.fill(0, y, inner, 1, ' ', { bg });
            frame.put(1, y, fit(item.label, inner - strWidth(right) - 4), { fg: on ? colors.onAccent : item.off ? colors.dim : colors.ink, bg });
            frame.put(inner - strWidth(right) - 1, y, right, { fg: on ? colors.onAccent : colors.dim, bg });
        });
        const choose = () => {
            const item = list[at] ?? (free && query ? free(query) : undefined);
            if (item && !item.off)
                exit(item);
        };
        return _jsx(Panel, { id: "dialog", modal: true, x: Math.floor((cols - width) / 2), y: Math.max(0, Math.min(3, rows - page - 6)), w: width, h: page + 6, title: title, onKeyCapture: e => {
                const { name } = e.key, by = { up: -1, down: 1, pageup: -page, pagedown: page }[name];
                if (name === 'escape')
                    exit();
                else if (name === 'enter')
                    choose();
                else if (by)
                    at = Math.abs(by) === 1 && list.length ? (at + by + list.length) % list.length : at + by;
                else if (name !== 'tab' && name !== 'backtab')
                    return;
                e.preventDefault();
                e.stopPropagation();
            }, children: _jsxs(Column, { x: 1, y: 0, w: inner, gap: 1, children: [_jsx(Input, { id: "query", accessibleLabel: placeholder, h: 1, value: query, placeholder: placeholder, focusStyle: { fg: colors.head, bg: roles(colors).field.bg }, onChange: e => { query = e.value; at = 0; } }), _jsx("surface", { id: "list", frame: frame, describe: () => list[at]?.label ?? empty, onPointer: e => {
                            if (e.action === 'wheel') {
                                at += e.deltaRows;
                                return;
                            }
                            if (!list[top + e.row])
                                return;
                            at = top + e.row;
                            choose();
                        } }), _jsxs("text", { h: 1, fg: colors.dim, overflow: "clip", children: [list.length > page ? `${at + 1} of ${list.length}   ` : '', "Enter choose   Esc close"] })] }) });
    });
}
/**
 * Ask for one or more values. `check(values)` may return a message to keep the
 * dialog open. Resolves to an object, or undefined on Escape.
 */
export function ask(ui, colors, { title, fields, action = 'OK', check, note }) {
    const values = Object.fromEntries(fields.map(f => [f.id, f.value ?? '']));
    let error;
    return open(ui, colors, ({ cols, rows, exit, focus, focused }) => {
        const width = Math.min(cols - 2, 68), height = fields.length * 3 + (note ? 2 : 0) + 5;
        const submit = () => {
            error = check?.(values);
            if (!error)
                exit(values);
        };
        const list = rows < height ? fields.filter(f => f.id === (focused ?? fields[0].id) || fields.length === 1) : fields;
        return _jsx(Panel, { id: "dialog", modal: true, center: true, w: width, h: Math.min(rows, height), title: title, onKeyCapture: e => { if (e.key.name === 'escape') {
                exit();
                e.preventDefault();
                e.stopPropagation();
            } }, children: _jsxs(Column, { x: 1, w: width - 4, children: [note && _jsx("text", { h: 2, fg: colors.dim, overflow: "clip", children: fit(note, width - 4) }), list.map(field => [
                        _jsx("text", { h: 1, fg: colors.soft, overflow: "clip", children: field.label }),
                        _jsx(Input, { id: field.id, accessibleLabel: field.label, h: 1, value: values[field.id], placeholder: field.placeholder ?? '', focusStyle: { fg: colors.head, bg: roles(colors).field.bg }, onChange: e => { values[field.id] = e.value; error = undefined; }, onActivate: () => {
                                const next = fields[fields.indexOf(field) + 1];
                                if (next && list.includes(next))
                                    focus(next.id);
                                else
                                    submit();
                            } }),
                        _jsx("text", { h: 1, children: " " }),
                    ]), _jsx("text", { h: 1, fg: error ? colors.bad : colors.dim, overflow: "clip", children: error ? fit(error, width - 4) : ' ' }), _jsxs(Row, { h: 1, gap: 2, justify: "end", children: [_jsx(Button, { id: "cancel", onActivate: () => exit(), children: "Cancel" }), _jsx(Button, { id: "ok", onActivate: submit, children: action })] })] }) });
    });
}
/** Ask a question with named answers. Resolves to the answer's value. */
export function choose(ui, colors, { title, message, answers }) {
    const lines = message.split('\n');
    return open(ui, colors, context => {
        const { cols, exit, focus } = context;
        const row = answers.reduce((n, a) => n + strWidth(a.label) + 6, 0);
        const stacked = row > cols - 6, width = Math.min(cols - 2, Math.max(40, row + 4, ...lines.map(line => strWidth(line) + 6)));
        const buttons = answers.map(a => _jsx(Button, { id: a.value, h: 1, onActivate: () => exit(a.value), children: a.label }, a.value));
        return _jsx(Panel, { id: "dialog", modal: true, center: true, w: width, h: lines.length + (stacked ? answers.length : 1) + 5, title: title, onKeyCapture: e => { if (e.key.name === 'escape') {
                exit();
                e.preventDefault();
                e.stopPropagation();
            } }, onKey: e => { if (['left', 'right'].includes(e.key.name)) {
                e.preventDefault();
                focusBy(e.key.name === 'left' ? -1 : 1);
            } }, children: _jsxs(Column, { x: 1, y: 1, w: width - 4, gap: 1, children: [_jsx("text", { h: lines.length, fg: colors.ink, overflow: "clip", children: lines.map(line => fit(line, width - 4)).join('\n') }), stacked ? _jsx(Column, { children: buttons }) : _jsx(Row, { h: 1, gap: 2, justify: "end", children: buttons })] }) });
        function focusBy(step) {
            const at = answers.findIndex(a => a.value === context.focused);
            focus(answers[(at + step + answers.length) % answers.length].value);
        }
    }, { initialFocus: answers[0].value });
}
