// Generated from catalog/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Column, FocusScope, List, Panel, Row, Status, Text, runView, themes, useMemo, useState, } from '@lowtolerance/taf';
import { createCatalog, parseManifest } from '@lowtolerance/taf/manifest';
import workbench from '../workbench/app.js';
import reader from '../reader/app.js';
// Manifests are validated by the host. Keep the display literal and bounded
// even if an adapter supplies unexpected labels or service names.
const literal = (s, limit = 128) => typeof s === 'string' ? s.slice(0, limit).replace(/[^ -~]/g, '?') : '?';
function snapshot(catalog, id, notice, inventory) {
    try {
        const apps = inventory ?? catalog.discover().slice(0, 256);
        const index = apps.findIndex(app => app.id === id);
        const selected = Math.max(0, index);
        const current = apps[selected];
        const record = current && catalog.describe(current.id);
        if (!current)
            return { apps, selected, notice: 'No approved apps. R refreshes.' };
        if (!record || record.manifest.id !== current.id)
            return { apps: [], selected: 0, notice: 'App unavailable. R refreshes.' };
        if (id && index < 0)
            notice = 'App no longer available.';
        return { apps, selected, record, notice };
    }
    catch {
        return { apps: [], selected: 0, notice: 'Catalog unavailable. R retries.' };
    }
}
function details(record, width) {
    if (!record)
        return [];
    const { manifest: m, grants, sha256 } = record;
    const lines = [];
    function field(label, value) {
        const text = label + '  ' + value;
        for (let start = 0; start < text.length; start += width)
            lines.push(text.slice(start, start + width));
    }
    const names = values => values.slice(0, 32).map(s => literal(s)).join(', ') || 'none';
    field('ID', literal(m.id));
    field('Version', literal(m.version));
    field('TAF', literal(m.taf));
    field('Package grants', names(grants));
    field('Requires', names(m.requires));
    field('Optional', names(m.optional));
    if (sha256) {
        const digest = literal(sha256, 64);
        lines.push('SHA-256', digest.slice(0, 32), digest.slice(32));
    }
    else
        field('Source', 'Built in');
    field('Plain text', m.accessibility ? (m.accessibility.plain ? 'yes' : 'no') : 'not declared');
    field('Entry', literal(m.entry));
    if (m.actions.length)
        field('Actions', names(m.actions));
    if (m.panels.length)
        field('Panels', names(m.panels));
    if (m.events.length)
        field('Events', names(m.events));
    if (m.locales.length)
        field('Locales', names(m.locales));
    if (m.lifecycle)
        field('Lifecycle', literal(m.lifecycle.policy));
    if (m.storageSchema)
        field('Storage schema', String(m.storageSchema));
    for (const [id, v] of Object.entries(m.dependencies))
        field('Needs', literal(id) + '@' + literal(v));
    return lines;
}
// A host can grant just this app's preferences handle. Load once per visit
// and save only an explicit choice. A stale visit cannot overwrite a newer one.
function useCatalogPresentation(preferences) {
    const [choice, setChoice] = useState(() => {
        if (preferences) {
            try {
                const { schema, revision, data } = preferences.read();
                if (schema === 0 || (schema === 1 && typeof data?.plain === 'boolean'))
                    return { plain: data?.plain === true, revision };
            }
            catch { /* Keep an unavailable or newer record intact. */ }
        }
        return { plain: false };
    });
    function toggle() {
        const plain = !choice.plain;
        let revision;
        if (preferences && choice.revision !== undefined) {
            try {
                revision = preferences.update(1, old => ({ ...old, plain }), { expectedRevision: choice.revision });
            }
            catch { /* The local layout remains usable on a write conflict. */ }
        }
        setChoice({ plain, revision });
        return preferences && revision === undefined ? 'Layout changed for this visit only.' : undefined;
    }
    return [choice.plain, toggle];
}
function Catalog({ ui, catalog, initial, cols, rows, exit }) {
    const [state, setState] = useState(initial);
    const [page, setPage] = useState(0);
    const [plain, toggle] = useCatalogPresentation(ui.services.catalogPreferences);
    const { apps, selected, record, notice } = state;
    const wide = !plain && cols >= 76 && rows >= 18;
    const Layout = wide ? Row : Column;
    const Frame = plain ? Column : Panel;
    const w = Math.min(cols, 96), h = Math.min(rows, 26);
    const body = h - (plain ? 4 : wide ? 7 : 5);
    const width = plain ? w : wide ? w - 40 : w - 2;
    const height = Math.max(1, body - (wide ? 1 : 5));
    const lines = useMemo(() => details(record, Math.max(32, width)), [record, width]);
    const pages = Math.max(1, Math.ceil(lines.length / height));
    const shown = Math.min(page, pages - 1);
    const turn = delta => setPage((shown + delta + pages) % pages);
    function select(id, message, inventory) {
        setState(snapshot(catalog, id, message, inventory));
        setPage(0);
    }
    const refresh = () => select(apps[selected]?.id, 'Catalog refreshed.');
    function switchLayout() {
        const message = toggle();
        if (record || message)
            setState({ ...state, notice: message });
        setPage(0);
    }
    async function open() {
        if (!record)
            return;
        const id = record.manifest.id;
        try {
            // Let the catalog reauthorize this exact ID. Never look up a function
            // from a path or forward the parent's services to a child.
            await catalog.launch(id, (app, grants) => ui.push(app, grants));
            select(id);
        }
        catch (error) {
            if (ui.signal?.aborted)
                throw error;
            select(id, 'Could not open app. List refreshed.');
        }
    }
    function shortcuts(event) {
        const { key } = event;
        if (event.defaultPrevented || key.ctrl || key.alt)
            return;
        if (key.name === 'char' && key.ch?.toLowerCase() === 'r')
            refresh();
        else if (key.name === 'char' && key.ch?.toLowerCase() === 'p')
            switchLayout();
        else if (key.name === 'pageup')
            turn(-1);
        else if (key.name === 'pagedown')
            turn(1);
        else
            return;
        event.preventDefault();
    }
    if (cols < 40 || rows < 16)
        return _jsx(Text, { children: "Esc or resize to 40x16" });
    return (_jsxs(Frame, { ...(plain ? {} : { center: true, title: 'APPLICATION CATALOG', kind: 'double', fg: 14 }), w: w, h: h, onKey: shortcuts, children: [plain && _jsx(Text, { h: 1, children: "APPLICATION CATALOG  Plain" }), _jsxs(Column, { padding: wide ? 1 : 0, fg: plain ? 15 : 7, children: [_jsxs(Layout, { h: body, gap: wide ? 2 : 0, children: [_jsxs(Column, { w: wide ? 34 : width, h: wide ? body : 4, children: [_jsxs(Text, { fg: 11, children: ["Apps   ", apps.length ? selected + 1 : 0, " / ", apps.length] }), _jsx(List, { id: "apps", autoFocus: true, accessibleLabel: "Approved apps", grow: 1, fg: 15, items: apps.map(app => literal(app.label, 32)), selected: selected, onChange: ({ value }) => select(apps[value].id, undefined, apps), onActivate: open })] }), _jsxs(Column, { w: width, h: height + 1, children: [_jsxs(Text, { fg: 11, children: ["Details   ", shown + 1, " / ", pages] }), _jsx(Text, { h: height, overflow: "clip", children: lines.slice(shown * height, (shown + 1) * height).join('\n') })] })] }), _jsxs(FocusScope, { as: "row", arrows: "horizontal", id: "actions", h: 1, gap: 1, children: [_jsx(Button, { id: "open", disabled: !record, onActivate: open, children: "Open" }), _jsx(Button, { id: "prev", disabled: pages === 1, onActivate: () => turn(-1), children: "Prev" }), _jsx(Button, { id: "next", disabled: pages === 1, onActivate: () => turn(1), children: "Next" })] }), _jsxs(FocusScope, { as: "row", arrows: "horizontal", id: "tools", h: 1, gap: 1, children: [_jsx(Button, { id: "refresh", onActivate: refresh, children: "Refresh" }), _jsx(Button, { id: "layout", onActivate: switchLayout, children: plain ? 'P Panel' : 'P Plain' }), _jsx(Button, { id: "quit", onActivate: () => exit(), children: "Quit" }), _jsx(Text, { fg: 11, children: "Esc" })] }), _jsx(Status, { children: notice || 'Arrows browse  Enter open  PgUp/PgDn' })] })] }));
}
export function catalogApp(ui, catalog) {
    const initial = snapshot(catalog);
    return runView(ui, ({ cols, rows, exit }) => _jsx(Catalog, { ui: ui, catalog: catalog, initial: initial, cols: cols, rows: rows, exit: exit }), {
        pointer: true, theme: themes.ocean,
        onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); },
    });
}
// Two preinstalled examples. No file reads, dynamic imports or installation.
export default function catalogDemo(ui) {
    const options = { target: '1.4.0' };
    const manifests = new Map(), bindings = new Map();
    function bind(app, fields) {
        const json = JSON.stringify({ schema: 1, version: '0.1.0', ...fields });
        const m = parseManifest(json, options);
        manifests.set(m.id, m);
        bindings.set(m.id, { entry: m.entry, version: m.version, app });
        return json;
    }
    const descriptors = [
        bind(workbench, { id: 'example.workbench', entry: 'workbench', label: 'Workbench', taf: '^1.4.0' }),
        bind(reader, { id: 'example.reader', entry: 'reader', label: 'Community board', taf: '^1.3.0',
            actions: ['next', 'plain', 'quit'], accessibility: { plain: true } }),
    ];
    const trusted = createCatalog(descriptors, bindings, () => new Map(), options);
    return catalogApp(ui, { ...trusted, describe(id) {
            const manifest = manifests.get(id);
            if (manifest)
                return { manifest, grants: [] };
        } });
}
