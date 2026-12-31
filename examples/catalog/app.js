// Generated from catalog/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { interfaceTheme, Button, Column, Container, FocusScope, List, Panel, Stack, Status, Text, runView, themes, useMemo, useState, useContainerSize, LocaleProvider, LocalizedText, useLocale, } from '@lowtolerance/taf';
import { createCatalog, parseManifest } from '@lowtolerance/taf/manifest';
import { createLocale } from '@lowtolerance/taf/locale';
import { measure } from '@lowtolerance/taf/term/measure';
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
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
            return { apps, selected, notice: 'empty' };
        if (!record || record.manifest.id !== current.id)
            return { apps: [], selected: 0, notice: 'unavailable' };
        if (id && index < 0)
            notice = 'removed';
        return { apps, selected, record, notice };
    }
    catch {
        return { apps: [], selected: 0, notice: 'failed' };
    }
}
function details(record, width, t, encoding) {
    if (!record)
        return [];
    const { manifest: m, grants, sha256 } = record;
    const lines = [];
    function field(label, value) {
        const text = label + '  ' + value;
        let line = '', cells = 0;
        for (const run of measure(text, { width: 'grapheme', encoding })) {
            if (cells + run.cells > width) {
                lines.push(line);
                line = '';
                cells = 0;
            }
            line += run.display;
            cells += run.cells;
        }
        lines.push(line);
    }
    const names = values => values.slice(0, 32).map(s => literal(s)).join(', ') || t('none');
    field('ID', literal(m.id));
    field(t('version'), literal(m.version));
    field('TAF', literal(m.taf));
    field(t('grants'), names(grants));
    field(t('requires'), names(m.requires));
    field(t('optional'), names(m.optional));
    if (sha256) {
        const digest = literal(sha256, 64);
        lines.push('SHA-256', digest.slice(0, 32), digest.slice(32));
    }
    else
        field(t('source'), t('builtin'));
    field(t('plainText'), m.accessibility ? (m.accessibility.plain ? t('yes') : t('no')) : t('unknown'));
    field(t('entry'), literal(m.entry));
    if (m.actions.length)
        field(t('actions'), names(m.actions));
    if (m.panels.length)
        field(t('panels'), names(m.panels));
    if (m.events.length)
        field(t('events'), names(m.events));
    if (m.locales.length)
        field(t('locales'), names(m.locales));
    if (m.lifecycle)
        field(t('lifecycle'), literal(m.lifecycle.policy));
    if (m.storageSchema)
        field(t('storage'), String(m.storageSchema));
    for (const [id, v] of Object.entries(m.dependencies))
        field(t('needs'), literal(id) + '@' + literal(v));
    return lines;
}
function language(tag) {
    try {
        return typeof tag === 'string' && new Intl.Locale(tag).language === 'es' ? 'es' : 'en';
    }
    catch {
        return 'en';
    }
}
// Read the host-scoped preference once. A stale visit cannot overwrite a newer
// one. Never persist a host default as the caller's explicit language choice.
function Catalog({ ui, ...props }) {
    const { catalogPreferences: preferences, locale: preferred, plain } = ui.services;
    const [choice, setChoice] = useState(() => {
        const defaults = { plain: plain === true };
        if (preferences) {
            try {
                const { schema, revision, data } = preferences.read();
                if (schema === 0)
                    return { ...defaults, revision };
                if (schema === 1 && typeof data?.plain === 'boolean')
                    return { plain: data.plain, locale: data.locale, revision };
            }
            catch { /* Leave unavailable records intact. */ }
        }
        return defaults;
    });
    const tag = language(choice.locale ?? preferred);
    const locale = useMemo(() => createLocale({ locale: tag, catalogs: { en, es } }), [tag]);
    function change(switchLanguage) {
        const update = switchLanguage ? { plain: choice.plain, locale: tag === 'en' ? 'es' : 'en' }
            : { plain: !choice.plain };
        let revision;
        if (preferences && choice.revision !== undefined) {
            try {
                revision = preferences.update(1, old => ({ ...old, ...update }), { expectedRevision: choice.revision });
            }
            catch { /* A session can still change its own presentation. */ }
        }
        setChoice({ ...choice, ...update, revision });
        return preferences && revision === undefined ? 'local' : undefined;
    }
    const simple = ui.capabilities?.plain || choice.plain;
    return _jsx(LocaleProvider, { value: locale, children: _jsx(Container, { center: !simple, w: Math.min(props.cols, 96), h: Math.min(props.rows, 26), breakpoints: simple ? single : panels, children: _jsx(CatalogView, { ...props, ui: ui, plain: simple, change: change }) }) });
}
const single = { ready: { minCols: 40, minRows: 16 }, labels: { minCols: 52 } };
const panels = { ...single, dual: { minCols: 76, minRows: 18 } };
function CatalogView({ ui, encoding, catalog, initial, exit, plain, change, demo }) {
    const locale = useLocale();
    const t = (key, values) => locale.text('catalog.' + key, values);
    const [state, setState] = useState(initial);
    const [page, setPage] = useState(0);
    const { apps, selected, record, notice } = state;
    const { cols: w, rows: h, active } = useContainerSize();
    const wide = active.includes('dual');
    const dual = style => plain ? undefined : { dual: style };
    const Frame = plain ? Column : Panel;
    const body = h - (plain ? 4 : wide ? 7 : 5);
    const width = plain ? w : wide ? w - 40 : w - 2;
    const height = Math.max(1, body - (wide ? 1 : 5));
    const lines = useMemo(() => details(record, Math.max(32, width), t, encoding), [record, width, locale, encoding]);
    const pages = Math.max(1, Math.ceil(lines.length / height));
    const shown = Math.min(page, pages - 1);
    const turn = delta => setPage((shown + delta + pages) % pages);
    function select(id, message, inventory) {
        setState(snapshot(catalog, id, message, inventory));
        setPage(0);
    }
    const refresh = () => select(apps[selected]?.id, 'refreshed');
    const forced = ui.capabilities?.plain === true;
    function switchLayout(switchLanguage = false) {
        if (forced && !switchLanguage)
            return;
        const message = change(switchLanguage);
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
            await catalog.launch(id, (app, grants) => ui.push(app, demo ? { locale: locale.locale, plain } : grants));
            select(id);
        }
        catch (error) {
            if (ui.signal?.aborted)
                throw error;
            select(id, 'openFailed');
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
        else if (key.name === 'char' && key.ch?.toLowerCase() === 'l')
            switchLayout(true);
        else if (key.name === 'pageup')
            turn(-1);
        else if (key.name === 'pagedown')
            turn(1);
        else
            return;
        event.preventDefault();
    }
    if (!active.includes('ready'))
        return _jsx(LocalizedText, { message: "catalog.resize" });
    return (_jsxs(Frame, { theme: interfaceTheme(ui.capabilities), ...(plain ? {} : { title: t('title'), kind: 'double', fg: 14 }), language: locale.locale, w: w, h: h, onKey: shortcuts, children: [plain && _jsx(LocalizedText, { h: 1, message: "catalog.plainTitle" }), _jsxs(Column, { responsive: dual({ padding: 1 }), fg: plain ? 15 : 7, children: [_jsxs(Stack, { h: body, responsive: dual({ direction: 'row', gap: 2 }), children: [_jsxs(Column, { w: width, h: 4, responsive: dual({ w: 34, h: body }), children: [_jsx(LocalizedText, { fg: 11, message: "catalog.apps", values: { current: apps.length ? selected + 1 : 0, total: apps.length } }), _jsx(List, { id: "apps", autoFocus: true, accessibleLabel: t('approved', { count: apps.length }), accessibleDescription: t('browse'), grow: 1, fg: 15, items: apps.map(app => demo ? t(app.id === 'example.reader' ? 'reader' : 'workbench') : literal(app.label, 32)), selected: selected, onChange: ({ value }) => select(apps[value].id, undefined, apps), onActivate: open })] }), _jsxs(Column, { w: width, h: height + 1, children: [_jsx(LocalizedText, { fg: 11, message: "catalog.details", values: { current: shown + 1, total: pages } }), _jsx(Text, { h: height, overflow: "clip", children: lines.slice(shown * height, (shown + 1) * height).join('\n') })] })] }), _jsxs(FocusScope, { as: "row", arrows: "horizontal", id: "actions", h: 1, gap: 1, children: [_jsx(Button, { id: "open", disabled: !record, onActivate: open, children: t('open') }), _jsx(Button, { id: "prev", disabled: pages === 1, onActivate: () => turn(-1), children: t('previous') }), _jsx(Button, { id: "next", disabled: pages === 1, onActivate: () => turn(1), children: t('next') })] }), _jsxs(FocusScope, { as: "row", arrows: "horizontal", id: "tools", h: 1, gap: 1, children: [_jsx(Button, { id: "refresh", accessibleLabel: t('refresh'), onActivate: refresh, children: active.includes('labels') ? t('refresh') : 'R' }), _jsx(Button, { id: "layout", disabled: forced, onActivate: () => switchLayout(), children: t(plain ? 'panel' : 'plain') }), _jsx(Button, { id: "language", accessibleLabel: t('language'), onActivate: () => switchLayout(true), children: t('switch') }), _jsx(Button, { id: "quit", onActivate: () => exit(), children: t('quit') }), _jsx(Text, { hidden: true, responsive: { labels: { hidden: false } }, fg: 11, children: "Esc" })] }), _jsx(Status, { children: t(notice || 'keys') })] })] }));
}
export function catalogApp(ui, catalog) {
    return runCatalog(ui, catalog, false);
}
// Only the two built-in apps receive the demo presentation preferences.
// A host-supplied catalog is solely responsible for all child grants.
function runCatalog(ui, catalog, demo) {
    const initial = snapshot(catalog);
    return runView(ui, ({ cols, rows, exit, encoding }) => _jsx(Catalog, { encoding: encoding, demo: demo, ui: ui, catalog: catalog, initial: initial, cols: cols, rows: rows, exit: exit }), {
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
        const json = JSON.stringify({ schema: 1, locales: ['en', 'es'], version: '0.1.0', ...fields });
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
    return runCatalog(ui, { ...trusted, describe(id) {
            const manifest = manifests.get(id);
            if (manifest)
                return { manifest, grants: [] };
        } }, true);
}
