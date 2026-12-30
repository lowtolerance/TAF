// Generated from ../packages/kit/example/workspace.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
// Liner Notes. Three working drafts live only for the duration of this visit.
import { Button, Column, Container, ContainerQuery, Editor, List, Panel, Row, Sprite, Status, Surface, Text, Timeline, decodeFrames, frameTrack, matchesSize, runView, themes, useContainerSize, useMemo, useState, } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { SplitPane } from '@lowtolerance/taf-kit';
const records = [
    { title: 'Dune Fence', artist: 'Vera Lines', color: 11, sky: 1, format: '12" LP',
        notes: 'A field recording from the dunes.\nThe snare is a screen door.\n\nSide A   Before the ferry\nSide B   The tide clock\n' },
    { title: 'Pocket Cinema', artist: 'Finch Street', color: 13, sky: 5, format: '7" SINGLE',
        notes: 'Cut in a shuttered movie house.\nEvery seat creaks in a different key.\n\nSide A   Balcony\nSide B   Exit lights\n' },
    { title: 'River Glass', artist: 'The Weirs', color: 14, sky: 4, format: '10" EP',
        notes: 'A baritone guitar and a bent horn.\nRecorded in one take at the pier.\n\nSide A   Breakwater\nSide B   Low light\n' },
];
const desk = { narrow: { maxCols: 42 }, shelf: { minCols: 116, minRows: 26 } };
const toolbar = { narrow: { w: 20 } };
const deskBody = { paired: { minCols: 68, minRows: 12 } };
const sleeve = { illustrated: { minCols: 28, minRows: 15 }, deluxe: { minCols: 52, minRows: 21 } };
// This meter has a fixed geometry and a single timeline across every layout.
// Sound is a host-granted preview effect. A silent host needs no substitute timer.
const meterFps = 4, frameMs = 1000 / meterFps;
const meter = decodeFrames({ version: 1, kind: 'sprite', cols: 10, rows: 1,
    frames: ['▄▌██▄ ▄ ▄ ', ' ▄██▌▌ ▄ ▄', '▄▄▌▄██▄  ▄', '  ▄▌███▄  ', '▄  ▄▌█▄██▄',
        '   ▄██▄ ▄ ', ' ▄▄▌▄ ▄ ▄ ', '▄ ▄ ▄  ▄  '].map(data => ({ data, durationMs: frameMs, fg: 11, bg: 1 })) });
const mix = { id: 'meter', loop: true, tracks: [frameTrack('levels', meter)], markers: [{ name: 'beat', atMs: 1000 }] };
// A keypress can shift the next sample anywhere within this meter frame.
const cues = [{ name: 'beat', asset: 'hat', maxLateMs: frameMs - 1 }];
// Draw two square pixels per character cell. The art is regenerated only
// when the sleeve changes size or the caller selects another record.
function cover(w, h, record) {
    const screen = new Screen(w, h);
    const { color, sky } = record;
    const stripes = [sky, sky, sky, color, 15, 0, sky];
    function pixel(x, y) {
        const dx = x - Math.floor(w * 0.64), dy = y - h;
        const r = Math.hypot(dx, dy);
        if (r < 1)
            return 15;
        if (r < h * 0.32)
            return color;
        if (r < h * 0.96)
            return Math.abs(dx - dy * 1.8) < h * 0.4 && Math.floor(r) % 2 ? 8 : 0;
        const band = Math.floor((x + y * 1.3) / Math.max(2, h / 2)) % 7;
        return stripes[band];
    }
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
            screen.set(x, y, '▀', pixel(x, y * 2), pixel(x, y * 2 + 1));
    return screen.snapshot();
}
function Sleeve({ record, notes, encoding }) {
    const { cols, rows, active } = useContainerSize();
    const large = active.includes('deluxe');
    const height = active.includes('illustrated') ? Math.min(18, Math.floor(rows * 0.42)) : 0;
    const art = useMemo(() => height ? cover(cols, height, record) : undefined, [cols, height, record]);
    return _jsxs(_Fragment, { children: [art && _jsx(Surface, { h: height, frame: art, describe: () => 'Vinyl record on a striped sleeve' }), _jsx(Status, { fg: 0, bg: record.color, align: "center", children: record.title.toUpperCase() }), _jsxs(Text, { h: 1, align: "center", fg: 15, children: [record.artist, large && '   /   ' + record.format] }), _jsx(Column, { grow: 1, responsive: { deluxe: { padding: 1 } }, children: _jsx(Text, { grow: 1, fg: 7, wrap: "word", encoding: encoding, decorative: true, children: notes }) })] });
}
function Pages({ record, notes, edit, focused, encoding }) {
    const { cols, rows, active } = useContainerSize();
    const [preferred, resize] = useState(null);
    const draft = _jsx(Panel, { title: "Draft", kind: "single", grow: 1, fg: focused === 'draft' ? 14 : 8, children: _jsxs(Column, { children: [_jsxs(Text, { h: 1, fg: record.color, children: [" ", record.artist, " / ", record.title] }), _jsx(Editor, { id: "draft", accessibleLabel: 'Notes for ' + record.title, autoFocus: true, grow: 1, placeholder: "Write liner notes", maxLength: 2048, textProfile: { encoding, width: 'grapheme' }, value: notes, onChange: ({ value }) => edit(value) }), _jsxs(Text, { h: 1, fg: 7, children: [" ", notes.trim() ? notes.trim().split(/\s+/u).length : 0, " words  /  session only"] })] }) });
    if (!active.includes('paired'))
        return draft;
    return _jsxs(SplitPane, { id: "divider", w: cols, h: rows, size: preferred ?? Math.floor(cols / 2), minFirst: 26, minSecond: 25, onResize: resize, focused: focused, accessibleLabel: "Draft width", children: [draft, _jsx(Panel, { title: "Sleeve", kind: "single", grow: 1, children: _jsx(Container, { id: "sleeve", breakpoints: sleeve, children: _jsx(Sleeve, { record, notes, encoding }) }) })] });
}
function Desk({ audio, ctx, encoding, record, selected, select, notes, edit, preview }) {
    const player = () => ctx.motion.get('meter');
    const moving = ctx.motion.mode === 'full', paused = player()?.status === 'paused';
    const hint = ctx.drag ? 'Release to set draft width. Esc cancels.' :
        ctx.focused === 'divider' ? 'Left / Right resize   Shift moves five cells   Home / End jump' :
            ctx.focused === 'records' ? 'Up / Down choose a record   Enter edits' :
                null;
    return _jsxs(_Fragment, { children: [_jsxs(Row, { h: 1, bg: 1, children: [_jsxs(Status, { fg: 15, grow: 1, children: [" LINER NOTES  /  ", selected + 1, " of ", records.length] }), _jsx(Timeline, { spec: mix, audio: audio, cues: cues, children: _jsx(Sprite, { id: "levels", decorative: true, sequence: meter, autoplay: false }) })] }), _jsxs(Row, { wrap: true, gap: 1, responsive: { narrow: { gap: 0 } }, children: [_jsx(Button, { id: "preview", responsive: toolbar, onActivate: preview, children: "F2 Proof" }), _jsx(Button, { id: "next", responsive: toolbar, onActivate: () => select((selected + 1) % records.length), children: "F3 Next" }), _jsx(Button, { id: "motion", responsive: toolbar, disabled: !moving, w: 9, onActivate: () => paused ? player().resume() : player().pause(), children: moving ? paused ? 'Play' : 'Pause' : 'Still' }), _jsx(Button, { id: "quit", responsive: toolbar, onActivate: () => ctx.exit(), children: "Quit" })] }), _jsxs(Row, { grow: 1, children: [_jsx(Panel, { w: 22, kind: "single", title: "Crate", hidden: true, responsive: { shelf: { hidden: false } }, children: _jsxs(Column, { children: [_jsx(List, { id: "records", h: records.length, items: records.map(item => item.title), accessibleLabel: "Records", selected: selected, onChange: ({ value }) => select(value), onActivate: () => ctx.focus('draft') }), _jsx(Text, { h: 1, decorative: true, fg: 6, children: "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500" }), _jsx(Text, { h: 1, fg: record.color, children: record.format }), _jsx(Text, { grow: 1, fg: 7, wrap: "word", children: "Drag the divider to change the sleeve. Tab to it and use the arrow keys for finer control." })] }) }), _jsx(Container, { id: "pages", grow: 1, breakpoints: deskBody, children: _jsx(Pages, { record, notes, edit, encoding, focused: ctx.focused }) })] }), _jsx(Status, { children: hint ?? _jsx(ContainerQuery, { minCols: 68, minRows: 15, otherwise: "Tab moves   Ctrl+Z undo   Esc quit", children: "Tab moves   Drag divider to resize   Ctrl+Z undo   Esc quit" }) })] });
}
export function Workspace({ ctx, audio, encoding = 'utf8' }) {
    const [drafts, setDrafts] = useState(() => records.map(r => r.notes));
    const [selected, select] = useState(0);
    const [proof, show] = useState(false);
    const record = records[selected], notes = drafts[selected];
    const edit = value => setDrafts(items => items.with(selected, value));
    // A key cancels capture before dispatch. Remember the last painted preview
    // so Escape cancels the drag without also quitting this visit.
    const dragging = Boolean(ctx.drag);
    const small = !matchesSize(ctx, { minCols: 40, minRows: 14 });
    function command(event) {
        const { name } = event.key;
        if (name === 'escape' && dragging)
            return event.preventDefault();
        if (name === 'escape')
            proof ? show(false) : ctx.exit();
        else if (name === 'f2')
            show(!proof);
        else if (name === 'f3' && !proof)
            select((selected + 1) % records.length);
        else
            return;
        event.preventDefault();
    }
    return _jsxs(_Fragment, { children: [_jsx(Container, { id: "desk", hidden: small, breakpoints: desk, onKey: command, children: _jsx(Desk, { ctx, audio, encoding, record, notes, edit, selected, select, preview: () => show(true) }) }), proof && _jsx(Panel, { id: "proof", modal: true, center: true, hidden: small, kind: "double", title: "Proof", w: Math.min(70, ctx.cols), h: Math.min(38, ctx.rows), onKey: command, children: _jsxs(Column, { children: [_jsx(Container, { grow: 1, breakpoints: sleeve, children: _jsx(Sleeve, { record, notes, encoding }) }), _jsx(Button, { id: "back", onActivate: () => show(false), children: "Esc Back to draft" })] }) }), small && _jsx(Text, { wrap: "word", onKey: ({ key }) => { if (key.name === 'escape')
                    ctx.exit(); }, children: "Resize to 40x14 or Esc to quit" })] });
}
export default function workspace(ui, { now, mode = 'full' } = {}) {
    return runView(ui, ctx => _jsx(Workspace, { ctx: ctx, audio: ui.services?.audio, encoding: ctx.encoding }), {
        pointer: true, theme: themes.ocean, motion: { mode, fps: meterFps }, now,
    });
}
