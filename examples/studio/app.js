// Generated from studio/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Editor, Layer, List, Panel, Row, Status, Surface, Tabs, Text, createTheme, draw, interfaceTier, runView } from '@lowtolerance/taf';
import { canonicalPath } from '@lowtolerance/taf/ui/routes';
import { samples } from './samples.js';
import { apiIndex, apiSpec } from '@lowtolerance/taf/dev';
import { pad } from '@lowtolerance/taf/term/width';
import { hex } from '@lowtolerance/taf/term/screen';
import { referenceProject, localProject } from './project.js';
import { adjustStep, captureDrag, describeStep, inputStep, studioKey, previewFrame, hostFrame, profiles, profileLabel, settings, simulate, sizes } from './preview.js';
import { inspectionLines, wrap } from './inspect.js';
// Simulator colors are independent of the app's chosen preview profile.
const palettes = [
    [0, 15, 14, 7, 4, 11, 13],
    [233, 255, 80, 146, 235, 222, 183],
    ['0c1424', 'e6edf8', '61e5cb', 'a6b7d2', '1a2942', 'ffc275', 'c6abff'].map(hex),
    ['0c1424', 'e6edf8', '9affed', 'a6b7d2', '1a2942', 'ffc275', 'c6abff'].map(hex),
].map(([ink, paper, sea, soft, rail, gold, violet], tier) => ({
    tier, ink, paper, sea, soft, rail, gold, violet,
    theme: createTheme({
        base: { fg: paper, bg: ink }, box: { fg: soft }, title: { fg: sea }, button: { fg: paper, bg: rail },
        status: { fg: sea, bg: rail }, selected: { fg: gold, bg: rail }, focus: { fg: 0, bg: tier ? sea : 7 }, field: { fg: paper, bg: ink },
    }),
}));
function studioView(ui, render, options) {
    return runView(ui, ctx => {
        const colors = palettes[interfaceTier(ui.capabilities)];
        ui.screen.clear(colors.theme.base);
        return _jsx(Layer, { w: ctx.cols, h: ctx.rows, theme: colors.theme, children: render(ctx, colors) });
    }, { ...options, clear: false });
}
const tabs = ['1 Files', '2 Preview', '3 Tree', '4 Trace', '5 Stats', '6 Tools'];
const titles = ['Sources', 'Preview', 'Components', 'Event trace', 'Performance', 'Project tools'];
const keys = hosted => [
    ...hosted ? [
        'K  Qualify and package. S submits the verified package for independent review.',
        'Esc or Ctrl+G cancels a queued or running job. Saving requires a new qualification.',
    ] : [],
    '1  Browse sources. Enter opens the file. F2 saves a writable draft. Esc returns.',
    'F4  Copilot reviews the selected file or unsaved editor buffer offline. Esc returns without applying changes.',
    '2  Preview the saved app. Enter activates the focused control. J sends Tab. Click a cell to send a click.',
    '3  Inspect the component tree, selected values, focus and layout.',
    '4  Follow input through routing, effects and frames.',
    '5  Inspect frame cost, budgets and transport counters.',
    '6  Run project tools. A opens the component reference.',
    'I  Send keys to Preview, including arrows, Space, Tab and Esc. F8 or Ctrl+G releases the keyboard.',
    'L  Launch Live. Esc belongs to the app. F8 or Ctrl+G toggles tools. In tools, Q stops and K sends the next key literally.',
    'Live tools: P pauses or resumes. Comma steps to the next timer. S cycles 0.5x, 0.25x, 0.1x and 1x.',
    'Live tools: 3 Tree, 4 Trace, 5 Stats, arrows scroll, 0 hides the dock. A narrow screen keeps the live counters.',
    'Comma steps a frame, period advances time in Preview or Live tools. [ and ] choose 1 to 1000 ms. Click, drag or scroll inside the app.',
    'C  Cycle web, ANSI16/CP437 and modern. Z changes the simulated size. M toggles reduced motion.',
    'R  Restart at step zero. U undoes a step. Each step reruns the app.',
    'N  Replay keyboard steps as plain CP437 text with motion reduced.',
    'F  Expand the captured frame. Arrows pan. Esc returns.',
    'E  Open the selected file. V validates. B builds. T runs tests.',
    ...hosted ? [] : [
        'D  Game Studio. Edit Skyglass, debug a tick or compare the four display tiers. Q returns.',
        'G  Next bundled sample. P runs Bitmap Plasma fullscreen. K qualifies and packages a local archive.',
        'X  Open Physics Lab paused in the inspector. In its Preview, X toggles the inspector. L starts Live.',
        'Lab: I sends app keys. Use [ and ] to select a body, J to push, N to step and P to run. F8 returns.',
        'Open a local project with taf studio DIR. Add --write to save sources. Add --trust-project only for trusted code.',
    ],
    'Q  Quit Studio. Esc returns from an open view.',
];
const safe = text => String(text).replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, '?');
const top = { line: 1, column: 1 };
const compact = ctx => ctx.cols < 70 || ctx.rows < 20;
const blank = { report: undefined, frame: undefined, steps: [], panX: 0, panY: 0 };
const reduced = ctx => ctx.motion.mode !== 'full';
const fileName = state => state.project.files[state.file];
function Header({ ctx, project, title, colors }) {
    const { tier, ink, paper, sea, rail, gold } = colors;
    return _jsxs(Row, { h: 1, bg: rail, children: [_jsx(Text, { w: 14, fg: tier ? ink : paper, bg: tier ? sea : 3, align: "center", children: "  TAF STUDIO  " }), _jsx(Text, { grow: 1, overflow: "ellipsis", children: pad('  ' + safe(title), ctx.cols - 14 - (ctx.cols >= 60 ? 19 : 0)) }), ctx.cols >= 60 && _jsx(Text, { w: 19, align: "end", fg: gold, children: project.mode + '  ' })] });
}
function Lines({ lines, w, h, heading, offset, scroll, colors }) {
    const { gold, sea, soft, violet, paper } = colors;
    const start = Math.max(0, Math.min(offset, lines.length - h + 1));
    return _jsxs(Layer, { w: w, h: h, onScroll: ({ deltaRows }) => scroll(deltaRows), children: [_jsx(Text, { fg: gold, w: w, overflow: "ellipsis", children: heading + '   ' + (lines.length ? start + 1 : 0) + '/' + lines.length }), lines.slice(start, start + h - 1).map((text, i) => _jsx(Text, { y: i + 1, w: w, h: 1, overflow: "clip", fg: text.startsWith('> ') ? sea : text.startsWith('#') ? soft : /^[A-Z]+  \//.test(text) ? violet : paper, children: text }, i))] });
}
function visibleOffset(pan, size, available) {
    return Math.max(0, Math.min(pan, size - available));
}
function Picture({ report, frame, colors, w, h, panX = 0, panY = 0, click, wheel, drag, input }) {
    const x = frame.cols > w ? -visibleOffset(panX, frame.cols, w) : Math.floor((w - frame.cols) / 2);
    const y = frame.rows > h ? -visibleOffset(panY, frame.rows, h) : Math.floor((h - frame.rows) / 2);
    const describe = () => report.semantics.map(v => (v.focused ? 'Focus ' : '') + (v.masked ? 'Protected field' : v.label)).join(' / ').slice(0, 512) || 'App preview';
    return _jsx(Layer, { w: w, h: h, children: _jsx(Surface, { id: "picture", x: x, y: y, w: frame.cols, h: frame.rows, frame: hostFrame(frame, colors.tier), describe: describe, autoFocus: !!click, focusable: !!click, pointerEvents: click ? 'auto' : 'none', onKeyCapture: input, onDrag: drag, onPointer: click ? e => e.action === 'click' ? click(e) : wheel?.(e) : undefined }) });
}
function Source({ state, w, h, select, open, colors }) {
    const { gold, sea, soft, violet, paper } = colors;
    const { project, file, source } = state;
    const wide = w >= 64, split = wide ? Math.min(34, Math.floor(w / 3)) : w;
    const text = source?.text.split('\n', h - 1) ?? [];
    return _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { fg: gold, w: split, overflow: "clip", children: ' FILES  /  ' + project.files.length }), project.files.length ?
                _jsx(List, { id: "files", autoFocus: true, accessibleLabel: "Project files", w: split, y: 1, h: h - 1, items: project.files, selected: file, onChange: ({ value }) => select(value), onActivate: () => open() }) :
                _jsx(Text, { y: 1, children: "No project files found" }), wide && _jsxs(Layer, { x: split + 1, w: w - split - 1, h: h, children: [_jsx(Text, { fg: sea, w: w - split - 1, overflow: "ellipsis", children: fileName(state) ?? 'No file' }), text.map((line, i) => _jsxs(Row, { y: i + 1, h: 1, children: [_jsx(Text, { w: 5, fg: soft, children: String(i + 1).padStart(3) + '  ' }), _jsx(Text, { grow: 1, overflow: "clip", fg: line.startsWith('import') ? violet : line.trimStart().startsWith('//') ? sea : paper, children: line })] }, i))] })] });
}
function Deck({ ctx, state, w, h, act, pointer, colors }) {
    const { sea, soft, gold } = colors;
    const { project, report, frame, steps } = state;
    const { cols, rows, profile } = settings(state);
    const wide = !compact(ctx), side = wide ? Math.min(31, Math.floor(w / 3)) : 0;
    // Buttons without a shortcut send one app key, like I followed by that
    // key. Studio's global shortcuts stay available until the app has focus.
    const controls = project.physics ? [
        ['i', 'Send lab keys'], ['l', 'Live app'], ['x', 'Inspector'],
        ['p', 'Pause / resume', true], ['n', 'One tick', true], ['[', 'Previous body', true], [']', 'Next body', true],
        ['j', 'Apply impulse', true], ['d', '2D / 3D', true], ['a', 'Vehicle track', true], ['m', 'Breach', true], ['y', 'Foundry', true], ['u', 'Undertow', true, 'undertow'], ['x', 'Skyline', true, 'skyline'], ['v', 'Replay', true],
        ['u', 'Undo'], ['c', 'Profile'], ['r', 'Reset'],
    ] : [['i', 'Send keys'], ['l', 'Live app'], ['.', '+' + state.interval + ' ms'], [',', 'Next frame'], ['[', 'Smaller step'], [']', 'Larger step'],
        ['enter', 'Enter'], ['j', 'Tab'], ['c', 'Profile'], ['z', 'Size'], ['m', 'Motion'], ['r', 'Reset']];
    const last = steps.at(-1);
    const heading = profileLabel[profile] + '  ' + cols + 'x' + rows;
    return _jsxs(Layer, { w: w, h: h, children: [wide && _jsxs(Panel, { w: side, h: h, title: " Simulator ", kind: "single", children: [_jsx(Text, { x: 1, fg: sea, children: heading }), _jsx(Text, { x: 1, y: 1, fg: soft, children: state.reduced ? 'Reduced motion' : 'Full motion' }), _jsx(Text, { x: 1, y: 2, fg: gold, children: 'Step ' + steps.length + (last ? '  /  ' + describeStep(last) : '') }), controls.slice(0, h - (project.samples && h >= 20 ? 8 : 6)).map(([key, name, send, id = key], i) => _jsx(Button, { id: 'cmd-' + id, x: 1, y: 4 + i, w: side - 4, h: 1, onActivate: () => send ? act('send', { key }) : act(key), children: (send || key === 'enter' ? '' : key.toUpperCase() + '  ') + name }, id)), project.samples && h >= 20 && _jsx(Button, { id: "sample", x: 1, y: h - 4, w: side - 4, onActivate: () => act('g'), children: "G  Sample" })] }), _jsxs(Layer, { x: side, w: w - side, h: h, children: [frame ? _jsx(Picture, { colors: colors, ...state, w: w - side, h: h, ...pointer }) :
                        _jsx(Text, { w: w - side, center: true, align: "center", children: project.capture ? 'Press R to capture' : 'Reopen with --trust-project to run' }), wide && report && h >= frame.rows + 4 &&
                        _jsx(Text, { w: w - side, y: h - 1, fg: soft, align: "center", children: report.inspector?.summary ?? 'Captured frame' })] })] });
}
// Take only a snapshot of the visible source and its current diagnostic.
// The analyzer gets no project, execution grant, model or writer.
function copilot(ui, project, source, diagnostic = '') {
    return ui.push(async (child) => {
        let notes = [];
        try {
            const { analyzeProject } = await import('@lowtolerance/taf/ai/copilot');
            const binding = project.sdk;
            const sdk = typeof binding === 'function' ? await binding() : binding;
            if (binding !== undefined && sdk === undefined)
                throw Error('Missing SDK binding');
            const suggestions = analyzeProject({ source, diagnostic, sdk });
            for (const { title, detail, line, fix } of suggestions) {
                notes.push('> ' + (line ? 'Line ' + line + '  ' : '') + safe(title), safe(detail));
                if (fix)
                    notes.push('- ' + safe(fix.before), '+ ' + safe(fix.after));
            }
            if (!notes.length)
                notes.push('No suggestions for this source.');
        }
        catch {
            notes = ['Offline analysis unavailable.'];
        }
        let offset = 0, range = 0, page = 1;
        function scroll(delta) {
            offset = Math.max(0, Math.min(range, offset + delta));
            return true;
        }
        return studioView(child, (ctx, colors) => {
            const { cols: w, rows: h } = ctx;
            if (w < 40 || h < 10)
                return _jsx(Text, { children: "Resize to 40x10 or Esc" });
            const lines = notes.flatMap(text => [...wrap(text, w - 2, ctx.encoding)]);
            page = h - 3;
            range = Math.max(0, lines.length - page);
            offset = Math.min(offset, range);
            return _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { w: w, fg: colors.paper, bg: colors.rail, children: " TAF COPILOT  /  Offline" }), _jsx(Layer, { id: "copilot", y: 1, x: 1, w: w - 2, h: h - 2, autoFocus: true, focusable: true, accessibleLabel: "Copilot suggestions", focusStyle: { fg: colors.paper, bg: colors.ink }, children: _jsx(Lines, { w: w - 2, h: h - 2, heading: "Review only", lines, offset, scroll, colors }) }), _jsxs(Row, { y: h - 1, gap: 1, children: [_jsx(Button, { onActivate: () => ctx.exit(), children: "Esc Back" }), _jsx(Button, { disabled: !offset, onActivate: () => scroll(-page), children: "PgUp" }), _jsx(Button, { disabled: offset === range, onActivate: () => scroll(page), children: "PgDn" })] })] });
        }, { pointer: true, onKey({ key }, ctx) {
                if (key.name === 'escape')
                    return ctx.exit();
                const delta = { up: -1, down: 1, pageup: -page, pagedown: page, home: -range, end: range };
                if (Object.hasOwn(delta, key.name))
                    scroll(delta[key.name]);
            } });
    });
}
// Use the regular editor and nested view lifetime. Navigation and Studio
// shortcuts cannot consume text destined for the editor.
function edit(ui, project, name, source, location, changed) {
    let text = source.text;
    let notice = location.code ? safe(location.code + '  ' + location.line + ':' + location.column + '  ' + location.message) : '';
    // A compiler jump often has a TS code nested under TAF_COMPILE.
    let diagnostic = [location.causeCode, location.code].filter(Boolean).join(' ');
    const review = () => copilot(ui, project, text, diagnostic);
    const dirty = () => text !== source.text;
    // Widget length limits normally accept a prefix of a paste. A source
    // editor must either take the whole edit or leave the draft intact.
    function guard(event) {
        if (!project.save)
            return;
        const { key } = event;
        const add = key.name === 'paste' ? key.text?.replace(/\r\n?/g, '\n').replaceAll('\t', '  ') :
            key.name === 'enter' ? '\n' : key.ch;
        if (!add)
            return;
        if ((key.name === 'paste' && key.text.length > 8192) || add.length > 16384 || text.length + add.length > 65536 ||
            /[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff\p{Bidi_Control}]/u.test(add)) {
            event.preventDefault();
            notice = 'Edit rejected. Check size and controls.';
        }
    }
    function save() {
        if (!project.save || !dirty())
            return;
        try {
            source = project.save(name, { revision: source.revision, text });
            changed(source);
            notice = 'Saved ' + name;
        }
        catch (error) {
            notice = safe(error.message);
        }
    }
    async function back(ctx) {
        if (!dirty() || await ctx.confirm('Discard unsaved edits?', { accept: 'Discard' }))
            ctx.exit();
    }
    return studioView(ui, (ctx, colors) => {
        const { paper, ink } = colors;
        const { cols: w, rows: h } = ctx;
        if (w < 40 || h < 10)
            return _jsx(Text, { children: "Resize to 40x10 or Esc" });
        return _jsxs(Layer, { w: w, h: h, children: [_jsx(Header, { colors: colors, ctx: ctx, project: project, title: (dirty() ? '* ' : '') + name }), _jsx(Editor, { id: "source", accessibleLabel: name, autoFocus: true, w: w, h: h - 3, y: 1, value: text, initialCursor: location, focusStyle: { fg: paper, bg: ink }, readOnly: !project.save, onKeyCapture: guard, textProfile: { width: 'grapheme', encoding: ctx.encoding }, maxLength: 65536, onChange: ({ value }) => { text = value; notice = diagnostic = ''; } }), _jsx(Status, { y: h - 2, w: w, overflow: "ellipsis", children: notice || (project.save ?
                        'Ctrl+Z undo  Ctrl+Y redo  Tab controls' : 'Read only  /  Arrows and PgUp PgDn') }), _jsxs(Row, { y: h - 1, gap: 1, children: [project.save && _jsx(Button, { id: "save", disabled: !dirty(), onActivate: save, children: "F2 Save" }), _jsx(Button, { id: "review", onActivate: review, children: "F4 Copilot" }), _jsx(Button, { id: "back", onActivate: () => back(ctx), children: "Esc Back" })] })] });
    }, { pointer: true, onKey({ key }, ctx) {
            if (key.name === 'escape')
                return back(ctx);
            if (key.name === 'f4')
                return review();
            if (key.name === 'f2' || (key.ctrl && key.name === 's'))
                save();
        } });
}
// One clock and one child for the whole run, including inspection and steps.
// The footer stays visible even on a narrow terminal without a side panel.
async function play(ui, project, still, interval, openAudio) {
    let report, frame, current, closed = false, failure, warning = '';
    let controls = false, quote = false, paused = false, speed = 1, offset = 0;
    let section = project.physics ? 'physics' : 'stats', pinned;
    const dock = () => ui.cols >= 64 && (pinned ?? ui.cols >= 112) ? Math.min(38, ui.cols - (ui.cols >= 112 ? 80 : 40)) : 0;
    const size = () => ({ cols: Math.max(20, Math.min(240, ui.cols - dock())), rows: Math.max(8, Math.min(80, ui.rows - 1)) });
    const caps = ui.capabilities;
    const display = caps && { encoding: caps.encoding, color: caps.color || 16, pointer: caps.pointer,
        drag: caps.drag, maxFPS: Math.min(60, caps.maxFPS || 1) };
    const session = await project.live({ ...size(), ...(display ? { display } : {}), ...(openAudio ? { openAudio } : {}), clock: true, debug: true, signal: ui.signal, reducedMotion: still || !!caps?.plain,
        onFrame(next) {
            frame = previewFrame(next);
            report = next;
            current?.invalidate();
        } });
    session.finished.then(({ error }) => { failure = error; closed = true; current?.exit(); });
    if (project.physics)
        session.key({ name: 'char', ch: 'i' });
    function accepted(ok) {
        warning = ok ? '' : 'Input rejected or stale';
        return ok;
    }
    function resize() {
        const { cols, rows } = size();
        accepted(session.resize(cols, rows));
    }
    function toggle() {
        controls = !controls;
        quote = false;
        warning = '';
        current.focus('picture');
    }
    function input(e) {
        e.preventDefault();
        const { key } = e;
        if (studioKey(key) && !quote)
            return toggle();
        if (!controls || quote) {
            quote = false;
            accepted(session.key(key));
            return;
        }
        const k = key.ch?.toLowerCase() ?? key.name;
        warning = '';
        if (k === 'q')
            return current.exit();
        if (k === 'escape')
            return toggle();
        if (k === 'k') {
            quote = true;
            return;
        }
        if (['3', '4', '5', '0'].includes(k) || (k === 'x' && project.physics)) {
            const before = dock();
            pinned = k !== '0';
            if (pinned)
                section = ({ 3: 'tree', 4: 'trace', 5: 'stats', x: 'physics' })[k];
            offset = 0;
            if (before !== dock())
                resize();
            if (pinned && !dock())
                warning = 'Dock needs 64 columns';
            return;
        }
        if (k === 'up' || k === 'down') {
            offset = Math.max(0, offset + (k === 'up' ? -1 : 1));
            return;
        }
        if (k === '[' || k === ']') {
            interval = adjustStep(interval, k);
            return;
        }
        if (!session.speed) {
            warning = 'Clock needs the 1.6 SDK';
            return;
        }
        if (k === 'p' && accepted(session.speed(paused ? speed : 0)))
            paused = !paused;
        if (k === 's') {
            const next = ({ 1: 0.5, 0.5: 0.25, 0.25: 0.1, 0.1: 1 })[speed];
            if (accepted(session.speed(next))) {
                speed = next;
                paused = false;
            }
        }
        if ((k === '.' || k === ',') && accepted(session.advance(k === '.' ? interval : undefined)))
            paused = true;
    }
    try {
        await studioView(ui, (ctx, colors) => {
            const { gold, violet, sea } = colors;
            current = ctx;
            if (closed)
                ctx.exit();
            if (!ctx.drag)
                session.cancelDrag?.();
            const side = dock(), w = ctx.cols - side, h = Math.max(1, ctx.rows - 1);
            const { debug, frame: source } = report;
            const rate = paused ? 'Paused' : speed + 'x';
            const stats = debug ? '  #' + debug.frames + '  ' + debug.frame.durationMs + 'ms  ' + debug.frame.changedCells + ' cells  ' + debug.frame.misses + ' over' : '';
            const hint = ctx.cols < 72 ? 'Q Stop P , .' + interval + ' [] S' :
                'Q Stop P ' + (paused ? 'Resume' : 'Pause') + ' , Frame . +' + interval + 'ms [] S Speed 3-5 Dock ' + (project.physics ? 'X Lab ' : '') + '0 Hide';
            const label = controls ? 'F8 App' : 'F8 Tools';
            const info = quote ? ' Next key goes to app' : warning ||
                (controls ? ' ' + rate + '  ' + hint : ' LIVE  ' + rate + stats + '  ' + project.name + '  Ctrl+G tools');
            const lines = side ? inspectionLines(report, section, side - 2, true, ctx.encoding) : [];
            offset = Math.min(offset, Math.max(0, lines.length - h + 1));
            const token = source.pointerRevision;
            return _jsxs(Layer, { w: ctx.cols, h: ctx.rows, children: [_jsx(Picture, { colors: colors, report: report, frame: frame, w: w, h: h, input: input, click: e => accepted(session.click(e.col, e.row, token, e)), wheel: e => accepted(session.wheel?.(e.col, e.row, e.deltaRows, token, e)), drag: source.pointerDrag && session.drag ? e => { accepted(session.drag(e, token)); } : undefined }), side > 0 && _jsx(Layer, { x: w + 1, w: side - 2, h: h, children: _jsx(Lines, { colors: colors, lines: lines, w: side - 2, h: h, offset: offset, heading: 'LIVE / ' + section, scroll: delta => { offset = Math.max(0, offset + delta); return true; } }) }), _jsxs(Row, { y: h, h: 1, children: [_jsx(Button, { id: "tools", w: 12, onActivate: toggle, children: label }), _jsx(Status, { grow: 1, fg: warning ? gold : controls ? violet : sea, overflow: "clip", children: info })] })] });
        }, { pointer: true, onResize: resize });
    }
    finally {
        current = undefined;
        await session.close();
    }
    if (failure)
        throw Error(failure);
    return { report, frame };
}
const jobs = {
    validate: ['V  Validate manifest', 'v'],
    build: ['B  Build', 'b', 'Compile the project and write dist/?'],
    test: ['T  Run tests', 't', 'Build dist/ and run project tests?'],
    qualify: ['K  Qualify + package', 'k', 'Build, test and package this app?'],
    submit: ['S  Submit for review', 's', 'Submit for independent review?'],
};
// A hosted tool may wait in the operator's queue. Keep one input owner
// while it runs and wait for cleanup before returning to the editor.
async function progress(ui, title, run) {
    const stop = new AbortController();
    const signal = AbortSignal.any([ui.signal, stop.signal]);
    const cancel = () => stop.abort();
    let work;
    try {
        const result = await studioView(ui, (ctx, { sea }) => {
            work ??= Promise.resolve().then(() => {
                signal.throwIfAborted();
                return run(signal);
            }).then(lines => ctx.exit({ lines }), error => ctx.exit({ error }));
            return _jsxs(Panel, { center: true, w: 36, h: 5, title: " Project tools ", children: [_jsx(Text, { x: 1, fg: sea, children: (signal.aborted ? 'Cancelling' : 'Running') + ' / ' + title }), _jsx(Button, { id: "cancel", x: 1, y: 2, disabled: signal.aborted, onActivate: cancel, children: "Esc Cancel" })] });
        }, { pointer: true, onKey({ key }) {
                if (key.name === 'escape' || (key.ctrl && key.name === 'g'))
                    cancel();
            } });
        if ('error' in result) {
            if (stop.signal.aborted)
                return;
            throw result.error;
        }
        return result.lines;
    }
    finally {
        stop.abort();
        await work;
    }
}
function problem(error) {
    const lines = [safe(error.message ?? error)];
    if (error.evidence?.stage)
        lines.push('Stopped during ' + error.evidence.stage);
    for (const d of error.diagnostics ?? []) {
        lines.push((d.file ? d.file + ':' + d.line + ':' + d.column + '  ' : '') + d.code + '  ' + d.message);
    }
    if (error.code) {
        try {
            lines.push(apiSpec({ diagnostic: error.code }).diagnostics[error.code]);
        }
        catch { /* Other SDK versions may have different diagnostic codes. */ }
    }
    if (error.output)
        lines.push(...error.output.slice(0, 16000).split(/\r?\n/));
    return lines;
}
function read(state, index) {
    state.source = undefined;
    state.file = index;
    try {
        if (fileName(state))
            state.source = state.project.read(fileName(state));
    }
    catch (error) {
        state.notice = safe(error.message);
    }
}
function workspace(project) {
    const state = { ...blank, project, tab: project.samples ? 1 : 0, offset: 0, profile: 0, size: 0, reduced: false, tool: 0, interval: 100 };
    if (project.physics) {
        state.profile = profiles.indexOf('ansi');
        state.steps = [{ key: 'p' }, { key: 'i' }];
    }
    read(state, 0);
    return state;
}
async function studio(ui, project) {
    const destination = canonicalPath(ui.services?.destination);
    const link = /^\/studio(?:\/project\/([^/]+))?(?:\/(files|preview|tree|trace|stats|tools))?$/.exec(destination);
    const id = link?.[1];
    if (id) {
        // Select a trusted bundled sample or verify the one project already
        // bound by the host. A link never becomes a filename or a trust flag.
        if (project.samples) {
            const index = samples.findIndex(([, folder]) => folder === id);
            if (index < 0)
                throw Error('Studio project unavailable');
            project = referenceProject(index);
        }
        else if (ui.services.projectId !== id)
            throw Error('Studio project unavailable');
    }
    const state = workspace(project);
    if (link?.[2])
        state.tab = ['files', 'preview', 'tree', 'trace', 'stats', 'tools'].indexOf(link[2]);
    state.reduced = !!ui.reducedMotion;
    let ctx, range = 0, height = 0;
    if (project.samples)
        await simulate(state, {}, ui.signal);
    function switchTo(tab) {
        state.sending = false;
        state.tab = tab;
        state.offset = 0;
        state.notice = state.sheet = state.expanded = undefined;
    }
    function sheet(title, lines, jump) {
        state.offset = 0;
        state.expanded = false;
        state.sending = false;
        state.sheet = { title, lines, jump };
    }
    function scroll(delta) {
        state.offset = Math.min(range, Math.max(0, Math.min(state.offset, range) + delta));
        return true;
    }
    async function open(location = top) {
        const name = fileName(state);
        read(state, state.file);
        if (!state.source)
            return;
        await ui.push(child => edit(child, state.project, name, state.source, location, source => {
            Object.assign(state, blank, { source, lastLive: undefined, qualified: false, notice: 'Saved. Press R to preview changes.' });
        }));
    }
    async function act(key, step) {
        const { project, steps, profile, size, tab, frame } = state;
        state.notice = '';
        try {
            if (key === 'q' || key === 'escape')
                return ctx.exit();
            if (tab === 5 && key === 'y') {
                state.notice = ui.services.audio?.play('studio.test').active ? 'Test tone sent' : 'Silent / check --syncterm-audio';
                return;
            }
            if (key === 'n') {
                if (!project.capture) {
                    state.notice = 'Reopen with --trust-project to run';
                    return;
                }
                if (steps.some(s => s.click || s.tap || s.drag || s.wheel))
                    return sheet('Plain text', ['Pointer steps cannot run in plain mode. Undo them or reset with R.']);
                const { cols, rows } = settings(state);
                const result = await project.capture({ cols, rows, steps, seed: 42, signal: ui.signal,
                    profile: 'ansi', plain: true, mouse: false, reducedMotion: true });
                const lines = result.text.trimEnd().split(/\r?\n/).slice(-512).map(safe);
                return sheet('Plain text / CP437', lines);
            }
            if (key === 'a') {
                const components = apiIndex().components.map(c => c.name);
                const name = await ui.push(child => studioView(child, ({ cols, rows, exit }) => _jsx(Panel, { center: true, w: Math.min(44, cols), h: Math.min(components.length + 2, rows), title: " Component reference ", children: _jsx(List, { items: components, accessibleLabel: "Components", h: Math.max(1, rows - 2), onActivate: ({ value }) => exit(components[value]) }) }), { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape')
                        exit(); } }));
                if (!name)
                    return;
                const [item] = apiSpec({ component: name }).components;
                const lines = Object.entries(item.properties).flatMap(([prop, d]) => [prop + (d.required ? '' : '?') + '  ' + d.type, ...(d.description ? ['  ' + d.description] : [])]);
                return sheet(item.name + ' / ' + item.props, lines);
            }
            if (key === '?')
                return sheet('Keyboard', keys(!!project.submit));
            if (key === 'd' && project.samples) {
                const { default: gameStudio } = await import('../game-studio/app.js');
                await ui.push(gameStudio);
                return;
            }
            if (key === 'p' && project.samples) {
                const { default: plasma } = await import('../bitmap/app.js');
                await ui.push(plasma);
                return;
            }
            if (key === 'x' && project.physics && tab === 1)
                return act('send', { key: 'i' });
            if ((key === 'g' || key === 'x') && project.samples) {
                const index = key === 'x' ? samples.findIndex(([, folder]) => folder === 'physics-lab') : (project.index + 1) % project.samples.length;
                if (index < 0)
                    return sheet('Physics Lab', ['Install both optional solvers alongside this SDK, then reopen Studio.',
                        'npm install --save-exact @dimforge/rapier2d-compat@0.21.0 @dimforge/rapier3d-compat@0.21.0']);
                const next = workspace(referenceProject(index));
                await simulate(next, { reduced: state.reduced }, ui.signal);
                Object.assign(state, next, { lastLive: undefined });
                return;
            }
            if (key === 'e')
                return await open();
            if (key === 'f4' && tab === 0 && state.source)
                return await copilot(ui, project, state.source.text);
            const task = Object.keys(jobs).find(job => jobs[job][1] === key);
            if (task) {
                const [label, , ask] = jobs[task];
                if (!project[task]) {
                    if (task === 'submit')
                        return;
                    state.notice = project.previewOnly ? 'Build, test and package in the terminal.' : project.samples ? 'Open a local project for this tool.' : 'Reopen with --trust-project to run';
                    return;
                }
                if (task === 'submit' && !state.qualified) {
                    state.notice = 'Press K to qualify before submitting.';
                    return;
                }
                const accept = task === 'submit' ? 'Submit' : 'Run';
                if (ask && !project.samples && !await ctx.confirm(ask, { accept }))
                    return;
                let lines;
                if (project.submit) {
                    if (task === 'qualify')
                        state.qualified = false;
                    lines = await ui.push(child => progress(child, label.slice(3), signal => project[task]({ ...settings(state), signal })));
                    if (!lines) {
                        state.notice = 'Job cancelled.';
                        return;
                    }
                    // The host verifies the current sources and archive again on submit.
                    if (task === 'qualify')
                        state.qualified = true;
                    if (task === 'submit')
                        state.qualified = false;
                }
                else {
                    const { gold, rail } = palettes[interfaceTier(ui.capabilities)];
                    draw(ui.screen, _jsx(Status, { w: ctx.cols, y: ctx.rows - 2, fg: gold, bg: rail, children: ' Running ' + label.slice(3) + '...' }));
                    ui.flush();
                    lines = await project[task](settings(state));
                }
                const summary = { validate: 'Manifest valid', build: 'Build complete', test: 'Tests passed',
                    qualify: 'Package verified', submit: 'Submitted for review' };
                sheet(summary[task], lines);
                if (task === 'qualify' && state.qualified)
                    state.sheet.submit = true;
                return;
            }
            if (key === 'l' && !project.live) {
                state.notice = 'Reopen with --trust-project to run';
                return;
            }
            if (key === 'l') {
                state.lastLive = await ui.push(child => play(child, project, state.reduced || reduced(ctx), state.interval, ui.services.previewAudio));
                switchTo(2);
                state.notice = 'Live session stopped. Inspecting last frame.';
                return;
            }
            if (tab === 1 && key === 'i') {
                if (!frame || state.report.exited) {
                    state.notice = 'Press R to start a preview.';
                    return;
                }
                state.sending = true;
                ctx.focus('picture');
                return;
            }
            if (tab === 1 && (key === '[' || key === ']')) {
                state.interval = adjustStep(state.interval, key);
                state.notice = 'Step length ' + state.interval + ' ms';
                return;
            }
            if (key === 'f' && frame && tab === 1) {
                state.expanded = !state.expanded;
                return;
            }
            if (/^[1-6]$/.test(key)) {
                switchTo(Number(key) - 1);
                if (key !== '2')
                    return;
                state.lastLive = undefined;
                if (frame)
                    return;
                key = 'r';
            }
            if (tab === 1 && frame && ['left', 'right', 'up', 'down'].includes(key)) {
                const wide = !compact(ctx) && !state.expanded;
                const w = ctx.cols - (wide ? Math.min(31, Math.floor(ctx.cols / 3)) : 0);
                const h = ctx.rows - (state.expanded ? 0 : 4);
                state.panX = visibleOffset(state.panX + (key === 'left' ? -4 : key === 'right' ? 4 : 0), frame.cols, w);
                state.panY = visibleOffset(state.panY + (key === 'up' ? -2 : key === 'down' ? 2 : 0), frame.rows, h);
                return;
            }
            const action = {
                c: { profile: (profile + 1) % profiles.length }, z: { size: (size + 1) % sizes.length },
                m: { reduced: !state.reduced }, u: { steps: steps.slice(0, -1) }, r: { steps: [] },
                j: { steps: [...steps, { key: 'tab' }] }, enter: { steps: [...steps, { key: 'enter' }] },
                '.': { steps: [...steps, { advance: state.interval }] }, ',': { steps: [...steps, { advance: 'frame' }] },
                send: { steps: [...steps, step] },
            };
            if (!Object.hasOwn(action, key))
                return;
            if (!project.capture) {
                state.notice = 'Reopen with --trust-project to run';
                return;
            }
            if (key === 'm' && reduced(ctx)) {
                state.notice = 'Host requires reduced motion';
                return;
            }
            if (key === 'z' || key === 'r')
                Object.assign(action[key], { panX: 0, panY: 0 });
            const { expanded, sending } = state;
            await simulate(state, action[key], ui.signal);
            state.lastLive = undefined;
            switchTo(1);
            state.expanded = expanded;
            state.sending = sending && !state.report.exited;
        }
        catch (error) {
            if (ui.signal?.aborted)
                throw error;
            if (error.code === 'TAF_STUDIO_STALE')
                state.qualified = false;
            state.expanded = false;
            const jump = error.diagnostics?.find(d => project.files.includes(d.file) && d.line && d.column);
            sheet(safe(error.code ?? 'Action failed'), problem(error), jump && { ...jump, causeCode: error.code });
        }
    }
    let path;
    const pointer = {
        click: ({ col, row }) => act('send', { click: [col, row] }),
        wheel: ({ col, row, deltaRows }) => act('send', { wheel: [col, row, deltaRows] }),
        drag(e) {
            path = captureDrag(path, e, state.frame);
            if (!path) {
                state.notice = 'Drag cancelled outside preview';
                return;
            }
            if (e.action === 'end') {
                const drag = path;
                path = undefined;
                return act('send', { drag });
            }
        },
    };
    function input(e) {
        e.preventDefault();
        if (studioKey(e.key)) {
            state.sending = false;
            return;
        }
        return act('send', inputStep(e.key));
    }
    function render(context, colors) {
        const { paper, ink, gold, soft, sea } = colors;
        ctx = context;
        const { cols: w, rows } = ctx, h = rows - 4;
        const { tab, project, frame, sheet: page } = state;
        const mini = compact(ctx);
        if (w < 40 || rows < 12) {
            state.sending = false;
            return _jsx(Text, { children: "Resize to 40x12 or Q to quit" });
        }
        if (reduced(ctx))
            state.reduced = true;
        const select = value => act(String(value + 1));
        const choose = value => { state.notice = ''; read(state, value); };
        if (!ctx.drag)
            path = undefined;
        if (state.sending && frame)
            return _jsxs(Layer, { w: w, h: rows, children: [_jsx(Picture, { colors: colors, ...state, w: w, h: rows - 1, ...pointer, input: input }), _jsxs(Row, { y: rows - 1, h: 1, children: [_jsx(Button, { id: "release", w: 14, onActivate: () => { state.sending = false; }, children: "F8 Release" }), _jsx(Status, { grow: 1, overflow: "clip", children: project.physics ? ' P run/hold  N step  [] body  J push  V replay  X Skyline  U Undertow  H help' :
                                    ' APP KEYS  /  Step ' + state.steps.length + '  /  Ctrl+G returns to Studio' })] })] });
        if (state.expanded && frame)
            return _jsx(Picture, { colors: colors, ...state, w: w, h: rows, ...pointer });
        const { cols, rows: sy, profile } = settings(state);
        const tools = Object.keys(jobs).filter(job => project[job]);
        const toolNames = [...tools.map(job => jobs[job][0]), 'A  Component reference', 'Y  Test audio', '?  Keyboard guide'];
        const hints = mini ? ['Enter open  F4 Copilot', 'I keys  L live  . step', 'Arrows scroll', 'Arrows scroll', 'Arrows scroll', 'Enter run'] :
            ['Enter open  E editor  F4 Copilot  2 preview', 'I keys  L live  . +' + state.interval + 'ms  [] step  C profile  N plain  Z size  F full',
                'Arrows scroll  2 preview', 'Arrows scroll  End latest', 'Arrows scroll  2 preview', 'Enter run  1 files'];
        let body, status = state.notice, hint = hints[tab];
        if (page || (tab >= 2 && tab <= 4)) {
            const report = state.lastLive?.report ?? state.report;
            const split = (!page && !mini && report && w >= 80) ? 42 : 0;
            const width = w - split - 2;
            const lines = page ? page.lines.slice(0, 512).flatMap(line => [...wrap(String(line).slice(0, 1024), width, ctx.encoding)]) :
                inspectionLines(report, ['tree', 'trace', project.physics ? 'physics' : 'stats'][tab - 2], width, false, ctx.encoding);
            const heading = page?.title ?? (project.physics && tab === 4 ? 'Physics' : titles[tab]) + (state.lastLive ? ' / live' : '');
            range = Math.max(0, lines.length - h + 1);
            height = h - 1;
            body = _jsxs(Layer, { w: w, h: h, id: "details", focusable: true, autoFocus: true, focusStyle: { fg: paper, bg: ink }, accessibleLabel: heading, children: [split > 0 && _jsx(Picture, { colors: colors, frame: state.lastLive?.frame ?? state.frame, report: report, w: split - 1, h: h, panX: Math.floor((report.frame.cols - split + 1) / 2), panY: Math.floor((report.frame.rows - h) / 2) }), _jsx(Layer, { x: split + 1, w: width, h: h, children: _jsx(Lines, { colors: colors, lines, w: width, h, heading, offset: state.offset, scroll }) })] });
            if (page)
                hint = page.jump ? 'Enter jump to source   Esc back' : page.submit ? 'Arrows scroll  Esc back  S submit' : 'Arrows scroll   Esc back';
            status ||= page ? page.title : state.lastLive ? 'Last live frame' : 'Last capture  /  ' + profileLabel[profile];
        }
        else if (tab === 0) {
            body = _jsx(Source, { colors: colors, state: state, w: w, h: h, select: choose, open: open });
            status ||= (project.save ? 'Editable' : 'Read only') + '  /  ' + (fileName(state) ?? 'Empty project');
        }
        else if (tab === 1) {
            body = _jsx(Deck, { colors: colors, state, ctx, act, w, h, pointer });
            status ||= profileLabel[profile] + '  ' + cols + 'x' + sy + '  /  ' + (state.report?.exited ? 'App exited. R resets' : 'Step ' + state.steps.length)
                + (state.reduced ? '  /  Still' : '') + (!mini && project.samples ? '  /  D games  G sample  X physics  P plasma' : '');
            if (project.physics)
                hint = mini ? 'I keys  L live  5 data' : 'I lab keys  L live  X inspect  5 body data  C profile  . time  U undo';
            else if (mini && project.samples)
                hint = 'X physics  I keys  L live';
        }
        else {
            body = _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { x: 1, fg: gold, children: "Project tools" }), _jsx(List, { id: "tools", accessibleLabel: "Project tools", autoFocus: true, y: 2, h: Math.min(h - 2, toolNames.length), w: w, items: toolNames, selected: state.tool, onChange: ({ value }) => { state.tool = value; }, onActivate: ({ value }) => act(toolNames[value][0].toLowerCase()) }), h > 3 + toolNames.length && _jsx(Text, { x: 1, y: 3 + toolNames.length, w: w - 2, h: h - 3 - toolNames.length, wrap: "word", fg: soft, children: project.samples ? 'Test both ANSI and web. Open a project with taf studio DIR to build and package.' :
                            project.previewOnly ? 'Web preview is read-only. Use the terminal for builds, tests and packaging.' :
                                project.submit ? 'K checks the saved project on ANSI and web. S sends the verified archive for independent review. Submission does not publish or activate the app.' :
                                    project.capture ? 'These actions execute local code. Qualification runs tests and both client checks before creating an archive.' :
                                        'Execution is off. Reopen a trusted checkout with taf studio DIR --trust-project to build, test or package.' })] });
            status ||= project.submit ? (state.qualified ? 'Verified. S submits for review.' : 'Press K to qualify before submitting.') :
                'Local only  /  ' + project.mode;
        }
        return _jsxs(Layer, { w: w, h: rows, children: [_jsx(Header, { colors: colors, ctx: ctx, project: project, title: project.name }), page ? _jsx(Text, { y: 1, fg: sea, children: "Output" }) :
                    _jsx(Tabs, { accessibleLabel: "Studio views", id: 'nav-' + tab, w: w, y: 1, h: 1, selected: tab, items: w < 60 ? ['1 Src', '2 Run', '3 UI', '4 Log', '5 ms', '6 Do'] : tabs, onChange: ({ value }) => select(value), onActivate: ({ value }) => select(value) }), _jsx(Layer, { y: 2, w: w, h: h, children: body }), _jsx(Status, { w: w, y: rows - 2, overflow: "ellipsis", children: ' ' + status }), _jsx(Text, { w: w, y: rows - 1, fg: soft, overflow: "clip", children: ' ' + hint + (page ? '' : mini ? '  ? Keys  Q Quit' : '   ? Keys   Q Quit') })] });
    }
    return studioView(ui, render, { pointer: true, async onKey({ key }) {
            const k = key.ch?.toLowerCase() ?? key.name;
            if (ctx.cols < 40 || ctx.rows < 12) {
                if (k === 'q' || k === 'escape')
                    ctx.exit();
                return;
            }
            if (k === 's' && (key.ctrl || key.alt))
                return;
            if (state.sheet || (state.tab >= 2 && state.tab <= 4 && !state.expanded)) {
                const delta = { up: -1, down: 1, pageup: 1 - height, pagedown: height - 1, home: -range, end: range };
                if (Object.hasOwn(delta, k))
                    return void scroll(delta[k]);
                if (state.sheet) {
                    const { jump } = state.sheet;
                    if (k === 's' && state.sheet.submit)
                        return act(k);
                    if (k === 'escape' || k === 'q')
                        switchTo(state.tab);
                    if (k === 'enter' && jump) {
                        switchTo(0);
                        state.file = state.project.files.indexOf(jump.file);
                        await open(jump);
                    }
                    return;
                }
            }
            if (state.expanded && (k === 'escape' || k === 'f')) {
                state.expanded = false;
                return;
            }
            if (state.tab === 1 && studioKey(key))
                return act('send', inputStep(key));
            return act(k);
        } });
}
export function projectStudio(options) {
    const project = localProject(options);
    return ui => studio(ui, project);
}
// The trusted host binds a single caller's capabilities before opening
// Studio. Neither the CLI nor the browser gallery accepts a submission port.
export function hostedStudio(project) {
    if (typeof project?.submit !== 'function' || project.samples || project.previewOnly)
        throw TypeError('Expected a hosted project with a review submission service.');
    return ui => studio(ui, project);
}
export default function sampleStudio(ui) {
    return studio(ui, referenceProject());
}
