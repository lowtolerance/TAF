// Generated from logbook/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
import { runView, themes } from '@lowtolerance/taf';
const palettes = ['ocean', 'amber', 'mono'];
const stations = [
    ['Low tide', 94.2, 'Ferry bells through the fog.\nBest reception near the water.'],
    ['Polar relay', 101.7, 'A weather report from last July.'],
    ['Night freight', 97.5, 'Six boxcars and a long whistle.'],
    ['Arcade roof', 88.9, 'High scores on a broken loop.'],
    ['Orbit six', 105.4, 'Two slow pulses. Then silence.'],
    ['Last diner', 90.5, 'Coffee, static, the morning news.'],
    ['Ghost channel', 103.1, 'You can hear your own receiver.'],
];
const columns = [
    { label: 'No.', key: 'number', w: 6, align: 'end' },
    { label: 'Station', key: 'name' },
    { label: 'MHz', key: 'mhz', w: 9, align: 'end' },
    { label: 'Favorite', key: 'star', w: 11, align: 'center' },
];
function frequency(text) {
    if (!/^\d{2,3}(\.\d)?$/.test(text) || Number(text) < 87.5 || Number(text) > 108)
        return 'Use 87.5 to 108.0 MHz with at most one decimal';
}
function edit(ui, entry, colors) {
    return runView(ui, ({ cols, rows, exit }) => {
        const small = cols < 56 || rows < 17;
        const theme = colors.current();
        // Keep the form mounted at zero size to preserve unsaved text and undo.
        return _jsxs(_Fragment, { children: [_jsx("box", { center: true, w: small ? 0 : Math.min(cols, 72), h: small ? 0 : Math.min(rows, 21), kind: "double", title: entry.name ? 'EDIT STATION' : 'NEW STATION', theme: theme, children: _jsxs("form", { id: "record", padding: 1, fg: theme.base.fg, onSubmit: ({ values }) => exit({ number: entry.number, name: values.name.trim(),
                            mhz: Number(values.mhz), notes: values.notes, favorite: values.favorite }), children: [_jsxs("row", { h: 1, children: [_jsx("text", { w: 12, children: "Station" }), _jsx("input", { name: "name", grow: 1, defaultValue: entry.name, maxLength: 38, required: "Enter a station name", placeholder: "Name" })] }), _jsxs("row", { h: 1, children: [_jsx("text", { w: 12, children: "MHz" }), _jsx("input", { name: "mhz", w: 12, defaultValue: String(entry.mhz), maxLength: 5, required: "Enter a frequency", validate: frequency, placeholder: "94.2" }), _jsx("checkbox", { name: "favorite", defaultChecked: entry.favorite, children: "Favorite" })] }), _jsx("box", { grow: 1, kind: "single", title: "Notes", children: _jsx("editor", { name: "notes", defaultValue: entry.notes, maxLength: 2000, placeholder: "Write a reception note" }) }), _jsx("formError", {}), _jsxs("row", { gap: 2, justify: "end", h: 1, children: [_jsx("button", { reset: true, children: "Reset" }), _jsx("button", { onActivate: () => exit(null), children: "Cancel" }), _jsx("button", { submit: true, children: "Save" })] }), _jsx("status", { align: "center", children: "Tab move  Ctrl+Z/Y undo/redo  Ctrl+S save  Esc back" })] }) }), small && _jsx("text", { children: "Resize to 56x17 or Esc to cancel" })] });
    }, {
        onKey({ key }, { exit }) {
            if (key.name === 'escape')
                exit(null);
            if (key.name === 'f2')
                colors.next();
        },
    });
}
// All records, view state and theme choices are local to this visit.
export function logbook(ui) {
    const records = stations.map(([name, mhz, notes], i) => ({ number: i + 1, name, mhz, notes, favorite: i === 2 }));
    let next = records.length + 1, selected = 0, palette = 0;
    const colors = {
        current: () => themes[palettes[palette]],
        next() { palette = (palette + 1) % palettes.length; },
    };
    async function open(index) {
        const entry = records[index] ?? { number: next, name: '', mhz: '', notes: '', favorite: false };
        const saved = await ui.push(child => edit(child, entry, colors));
        if (!saved)
            return;
        if (index === records.length)
            next++;
        records[index] = saved;
        selected = index;
    }
    return runView(ui, ({ cols, rows }) => {
        const theme = colors.current();
        const entry = records[selected];
        const stars = records.filter(r => r.favorite).length;
        const small = cols < 56 || rows < 17;
        return _jsxs(_Fragment, { children: [_jsx("box", { center: true, w: small ? 0 : Math.min(84, cols), h: small ? 0 : Math.min(24, rows), theme: theme, kind: "double", title: "SIGNAL LOGBOOK   /   TAF 0.3", children: _jsxs("column", { padding: 1, fg: theme.base.fg, children: [_jsxs("row", { h: 1, children: [_jsxs("text", { children: ["Stations  ", records.length, "    Favorites  ", stars] }), _jsxs("text", { grow: 1, align: "end", children: ["F2  ", palettes[palette].toUpperCase()] })] }), _jsx("table", { id: "stations", grow: 1, columns: columns, selected: selected, rows: records.map(r => ({ ...r, star: r.favorite ? 'Yes' : '-' })), emptyText: "Press N to add the first station", onChange: e => { selected = e.value; }, onActivate: e => open(e.value) }), _jsx("box", { h: 5, kind: "single", title: "Notes", children: _jsx("text", { fg: theme.base.fg, children: entry?.notes }) }), _jsx("text", { align: "center", children: "Up/down row   Left/right column   Space sort" }), _jsx("status", { align: "center", children: "N new   Enter edit   D delete   F2 theme   Esc quit" })] }) }), small && _jsx("text", { children: "Resize to 56x17 or Esc to quit" })] });
    }, {
        async onKey({ key }, { exit, confirm, cols, rows }) {
            if (key.name === 'escape')
                return exit(records);
            if (cols < 56 || rows < 17)
                return;
            if (key.name === 'f2')
                colors.next();
            if (key.ch?.toLowerCase() === 'n')
                await open(records.length);
            if (key.ch?.toLowerCase() === 'd' && records.length) {
                if (await confirm('Delete ' + records[selected].name + '?', { title: 'Logbook', theme: colors.current() })) {
                    records.splice(selected, 1);
                    selected = Math.min(selected, Math.max(0, records.length - 1));
                }
            }
        },
    });
}
