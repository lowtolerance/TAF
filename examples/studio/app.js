// Generated from studio/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Editor, Layer, List, Panel, Row, Status, Surface, Tabs, Text, createTheme, draw, runView } from '@lowtolerance/taf';
import { apiIndex, apiSpec } from '@lowtolerance/taf/dev';
import { pad } from '@lowtolerance/taf/term/width';
import { hex } from '@lowtolerance/taf/term/screen';
import { referenceProject, localProject } from './project.js';
import { previewFrame, profiles, profileLabel, settings, simulate, sizes } from './preview.js';
import { inspectionLines, wrap } from './inspect.js';
const ink = hex('0c1424'), paper = hex('e6edf8'), sea = hex('61e5cb'), soft = hex('a6b7d2');
const rail = hex('1a2942'), gold = hex('ffc275'), violet = hex('c6abff');
const theme = createTheme({
    base: { fg: paper, bg: ink }, box: { fg: soft }, title: { fg: sea }, button: { fg: paper, bg: rail },
    status: { fg: sea, bg: rail }, selected: { fg: gold, bg: rail }, focus: { fg: 0, bg: sea }, field: { fg: paper, bg: ink },
});
const tabs = ['1 Files', '2 Preview', '3 Tree', '4 Trace', '5 Stats', '6 Tools'];
const titles = ['Sources', 'Preview', 'Components', 'Event trace', 'Performance', 'Project tools'];
const keys = [
    '1  Browse sources. Enter opens the file. F2 saves a writable draft. Esc returns.',
    '2  Preview the saved app. Enter activates the focused control. J sends Tab. Click a cell to send a click.',
    '3  Inspect the component tree, selected values, focus and layout.',
    '4  Follow input through routing, effects and frames.',
    '5  Inspect frame cost, budgets and transport counters.',
    '6  Run project tools. A opens the component reference.',
    'L  Launch a live cell session. Esc stops it. Other keys go to the app.',
    'C  Cycle web, ANSI16/CP437 and modern. Z changes the simulated size. M toggles reduced motion.',
    'R  Restart at step zero. Period advances one second. U undoes a step. Each step reruns the app.',
    'F  Expand the captured frame. Arrows pan. Esc returns.',
    'G  Next bundled sample. E opens the selected file.',
    'V  Validate. B builds. T tests. K qualifies and packages a local archive.',
    'Open a local project with taf studio DIR. Add --write to save sources. Add --trust-project only for trusted code.',
    'Q  Quit Studio. Esc returns from an open view.',
];
const safe = text => String(text).replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, '?');
const top = { line: 1, column: 1 };
const compact = ctx => ctx.cols < 70 || ctx.rows < 20;
const blank = { report: undefined, frame: undefined, steps: [], panX: 0, panY: 0 };
const reduced = ctx => ctx.motion.mode !== 'full';
const fileName = state => state.project.files[state.file];
function Header({ ctx, project, title }) {
    return _jsxs(Row, { h: 1, bg: rail, children: [_jsx(Text, { w: 14, fg: ink, bg: sea, align: "center", children: "  TAF STUDIO  " }), _jsx(Text, { grow: 1, overflow: "ellipsis", children: pad('  ' + safe(title), ctx.cols - 14 - (ctx.cols >= 60 ? 19 : 0)) }), ctx.cols >= 60 && _jsx(Text, { w: 19, align: "end", fg: gold, children: project.mode + '  ' })] });
}
function Lines({ lines, w, h, heading, offset, scroll }) {
    const start = Math.max(0, Math.min(offset, lines.length - h + 1));
    return _jsxs(Layer, { w: w, h: h, onScroll: ({ deltaRows }) => scroll(deltaRows), children: [_jsx(Text, { fg: gold, w: w, overflow: "ellipsis", children: heading + '   ' + (lines.length ? start + 1 : 0) + '/' + lines.length }), lines.slice(start, start + h - 1).map((text, i) => _jsx(Text, { y: i + 1, w: w, h: 1, overflow: "clip", fg: text.startsWith('> ') ? sea : text.startsWith('#') ? soft : /^[A-Z]+  \//.test(text) ? violet : paper, children: text }, i))] });
}
function visibleOffset(pan, size, available) {
    return Math.max(0, Math.min(pan, size - available));
}
function Picture({ report, frame, w, h, panX = 0, panY = 0, click }) {
    const x = frame.cols > w ? -visibleOffset(panX, frame.cols, w) : Math.floor((w - frame.cols) / 2);
    const y = frame.rows > h ? -visibleOffset(panY, frame.rows, h) : Math.floor((h - frame.rows) / 2);
    const describe = () => report.semantics.map(v => (v.focused ? 'Focus ' : '') + (v.masked ? 'Protected field' : v.label)).join(' / ').slice(0, 512) || 'App preview';
    return _jsx(Layer, { w: w, h: h, children: _jsx(Surface, { id: "picture", x: x, y: y, w: frame.cols, h: frame.rows, frame: frame, describe: describe, autoFocus: !!click, focusable: !!click, pointerEvents: click ? 'auto' : 'none', onPointer: click ? e => e.action === 'click' && click(e.col, e.row) : undefined }) });
}
function Source({ state, w, h, select, open }) {
    const { project, file, source } = state;
    const wide = w >= 64, split = wide ? Math.min(34, Math.floor(w / 3)) : w;
    const text = source?.text.split('\n', h - 1) ?? [];
    return _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { fg: gold, w: split, overflow: "clip", children: ' FILES  /  ' + project.files.length }), project.files.length ?
                _jsx(List, { id: "files", autoFocus: true, accessibleLabel: "Project files", w: split, y: 1, h: h - 1, items: project.files, selected: file, onChange: ({ value }) => select(value), onActivate: () => open() }) :
                _jsx(Text, { y: 1, children: "No project files found" }), wide && _jsxs(Layer, { x: split + 1, w: w - split - 1, h: h, children: [_jsx(Text, { fg: sea, w: w - split - 1, overflow: "ellipsis", children: fileName(state) ?? 'No file' }), text.map((line, i) => _jsxs(Row, { y: i + 1, h: 1, children: [_jsx(Text, { w: 5, fg: soft, children: String(i + 1).padStart(3) + '  ' }), _jsx(Text, { grow: 1, overflow: "clip", fg: line.startsWith('import') ? violet : line.trimStart().startsWith('//') ? sea : paper, children: line })] }, i))] })] });
}
function Deck({ ctx, state, w, h, act }) {
    const { project, report, frame, steps } = state;
    const { cols, rows, profile } = settings(state);
    const wide = !compact(ctx), side = wide ? Math.min(31, Math.floor(w / 3)) : 0;
    const controls = [['l', 'Live app'], ['enter', 'Enter'], ['j', 'Tab'], ['.', '+1 second'], ['c', 'Profile'], ['z', 'Size'], ['m', 'Motion'], ['r', 'Reset']];
    const last = steps.at(-1);
    const heading = profileLabel[profile] + '  ' + cols + 'x' + rows;
    return _jsxs(Layer, { w: w, h: h, children: [wide && _jsxs(Panel, { w: side, h: h, title: " Simulator ", kind: "single", children: [_jsx(Text, { x: 1, fg: sea, children: heading }), _jsx(Text, { x: 1, y: 1, fg: soft, children: state.reduced ? 'Reduced motion' : 'Full motion' }), _jsx(Text, { x: 1, y: 2, fg: gold, children: 'Step ' + steps.length + (last ? '  /  ' + (last.key ?? (last.click ? 'click' : '+1s')) : '') }), controls.map(([key, name], i) => _jsx(Button, { id: 'cmd-' + key, x: 1, y: 4 + i, w: side - 4, h: 1, onActivate: () => act(key), children: (key === 'enter' ? '' : key.toUpperCase() + '  ') + name }, key)), project.samples && h >= 16 && _jsx(Button, { id: "sample", x: 1, y: h - 4, w: side - 4, onActivate: () => act('g'), children: "G  Sample" })] }), _jsxs(Layer, { x: side, w: w - side, h: h, children: [frame ? _jsx(Picture, { ...state, w: w - side, h: h, click: (col, row) => act('click', { click: [col, row] }) }) :
                        _jsx(Text, { w: w - side, center: true, align: "center", children: project.capture ? 'Press R to capture' : 'Reopen with --trust-project to run' }), wide && report && h >= frame.rows + 4 &&
                        _jsx(Text, { w: w - side, y: h - 1, fg: soft, align: "center", children: report.inspector?.summary ?? 'Captured frame' })] })] });
}
// Use the regular editor and nested view lifetime. Navigation and Studio
// shortcuts cannot consume text destined for the editor.
function edit(ui, project, name, source, location, changed) {
    let text = source.text;
    let notice = location.code ? safe(location.code + '  ' + location.line + ':' + location.column + '  ' + location.message) : '';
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
    return runView(ui, ctx => {
        const { cols: w, rows: h } = ctx;
        if (w < 40 || h < 10)
            return _jsx(Text, { children: "Resize to 40x10 or Esc" });
        return _jsxs(Layer, { w: w, h: h, children: [_jsx(Header, { ctx: ctx, project: project, title: (dirty() ? '* ' : '') + name }), _jsx(Editor, { id: "source", accessibleLabel: name, autoFocus: true, w: w, h: h - 3, y: 1, value: text, initialCursor: location, focusStyle: { fg: paper, bg: ink }, readOnly: !project.save, onKeyCapture: guard, textProfile: { width: 'grapheme', encoding: ctx.encoding }, maxLength: 65536, onChange: ({ value }) => { text = value; notice = ''; } }), _jsx(Status, { y: h - 2, w: w, overflow: "ellipsis", children: notice || (project.save ?
                        'Ctrl+Z undo  Ctrl+Y redo  Tab controls' : 'Read only  /  Arrows and PgUp PgDn') }), _jsxs(Row, { y: h - 1, gap: 1, children: [project.save && _jsx(Button, { id: "save", disabled: !dirty(), onActivate: save, children: "F2 Save" }), _jsx(Button, { id: "back", onActivate: () => back(ctx), children: "Esc Back" })] })] });
    }, { theme, pointer: true, onKey({ key }, ctx) {
            if (key.name === 'escape')
                return back(ctx);
            if (key.name === 'f2' || (key.ctrl && key.name === 's'))
                save();
        } });
}
// The live app has its own caller and clock. Its view receives input only
// while this child owns the keyboard. Escape always belongs to Studio.
async function play(ui, project, still) {
    let report, frame, current, closed = false;
    const size = () => ({ cols: Math.max(20, Math.min(240, ui.cols)), rows: Math.max(8, Math.min(80, ui.rows - 1)) });
    const session = await project.live({ ...size(), debug: true, signal: ui.signal, reducedMotion: still,
        onFrame(next) {
            frame = previewFrame(next);
            report = next;
            current?.invalidate();
        } });
    let failure;
    session.finished.then(({ error }) => { failure = error; closed = true; current?.exit(); });
    try {
        await runView(ui, ctx => {
            current = ctx;
            if (closed)
                ctx.exit();
            return _jsxs(Layer, { w: ctx.cols, h: ctx.rows, onKeyCapture: e => {
                    e.preventDefault();
                    if (e.key.name === 'escape')
                        ctx.exit();
                    else
                        session.key(e.key);
                }, children: [_jsx(Picture, { report: report, frame: frame, w: ctx.cols, h: Math.max(1, ctx.rows - 1), click: (x, y) => session.click(x, y, report.frame.pointerRevision) }), _jsx(Status, { w: ctx.cols, y: ctx.rows - 1, overflow: "clip", children: ' LIVE  /  Esc stops  /  ' + project.name })] });
        }, { theme, pointer: true, onResize() { const { cols, rows } = size(); session.resize(cols, rows); } });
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
    test: ['T  Run tests', 't', 'Build dist/ and execute project tests?'],
    qualify: ['K  Qualify + package', 'k', 'Build, test and write a local archive?'],
};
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
    const state = { ...blank, project, tab: project.samples ? 1 : 0, offset: 0, profile: 0, size: 0, reduced: false, tool: 0 };
    read(state, 0);
    return state;
}
async function studio(ui, project) {
    const state = workspace(project);
    state.reduced = !!ui.reducedMotion;
    let ctx, range = 0, height = 0;
    if (project.samples)
        await simulate(state, {}, ui.signal);
    function switchTo(tab) {
        state.tab = tab;
        state.offset = 0;
        state.notice = state.sheet = state.expanded = undefined;
    }
    function sheet(title, lines, jump) {
        state.offset = 0;
        state.expanded = false;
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
            Object.assign(state, blank, { source, lastLive: undefined, notice: 'Saved. Press R to preview changes.' });
        }));
    }
    async function act(key, step) {
        const { project, steps, profile, size, tab, frame } = state;
        state.notice = '';
        try {
            if (key === 'q' || key === 'escape')
                return ctx.exit();
            if (key === 'a') {
                const components = apiIndex().components.map(c => c.name);
                const name = await ui.push(child => runView(child, ({ cols, rows, exit }) => _jsx(Panel, { center: true, w: Math.min(44, cols), h: Math.min(components.length + 2, rows), title: " Component reference ", children: _jsx(List, { items: components, accessibleLabel: "Components", h: Math.max(1, rows - 2), onActivate: ({ value }) => exit(components[value]) }) }), { theme, pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape')
                        exit(); } }));
                if (!name)
                    return;
                const [item] = apiSpec({ component: name }).components;
                const lines = Object.entries(item.properties).flatMap(([prop, d]) => [prop + (d.required ? '' : '?') + '  ' + d.type, ...(d.description ? ['  ' + d.description] : [])]);
                return sheet(item.name + ' / ' + item.props, lines);
            }
            if (key === '?')
                return sheet('Keyboard', keys);
            if (key === 'g' && project.samples) {
                const next = workspace(referenceProject((project.index + 1) % project.samples.length));
                await simulate(next, { reduced: state.reduced }, ui.signal);
                Object.assign(state, next, { lastLive: undefined });
                return;
            }
            if (key === 'e')
                return await open();
            const task = Object.keys(jobs).find(job => jobs[job][1] === key);
            if (task) {
                const [label, , ask] = jobs[task];
                if (!project[task]) {
                    state.notice = project.samples ? 'Open a local project for this tool.' : 'Reopen with --trust-project to run';
                    return;
                }
                if (ask && !project.samples && !await ctx.confirm(ask, { accept: 'Run' }))
                    return;
                draw(ui.screen, _jsx(Status, { w: ctx.cols, y: ctx.rows - 2, fg: gold, bg: rail, children: ' Running ' + label.slice(3) + '...' }));
                ui.flush();
                const lines = await project[task](settings(state));
                const summary = { validate: 'Manifest valid', build: 'Build complete', test: 'Tests passed', qualify: 'Package verified' };
                return sheet(summary[task], lines);
            }
            if (key === 'l' && !project.live) {
                state.notice = 'Reopen with --trust-project to run';
                return;
            }
            if (key === 'l') {
                state.lastLive = await ui.push(child => play(child, project, state.reduced || reduced(ctx)));
                switchTo(2);
                state.notice = 'Live session stopped. Inspecting last frame.';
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
                '.': { steps: [...steps, { advance: 1000 }] }, click: { steps: [...steps, step] },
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
            const expanded = state.expanded;
            await simulate(state, action[key], ui.signal);
            state.lastLive = undefined;
            switchTo(1);
            state.expanded = expanded;
        }
        catch (error) {
            if (ui.signal?.aborted)
                throw error;
            state.expanded = false;
            const jump = error.diagnostics?.find(d => project.files.includes(d.file) && d.line && d.column);
            sheet(safe(error.code ?? 'Action failed'), problem(error), jump);
        }
    }
    function render(context) {
        ctx = context;
        const { cols: w, rows } = ctx, h = rows - 4;
        const { tab, project, frame, sheet: page } = state;
        const mini = compact(ctx);
        if (w < 40 || rows < 12)
            return _jsx(Text, { children: "Resize to 40x12 or Q to quit" });
        if (reduced(ctx))
            state.reduced = true;
        const select = value => act(String(value + 1));
        const choose = value => { state.notice = ''; read(state, value); };
        const click = (x, y) => act('click', { click: [x, y] });
        if (state.expanded && frame)
            return _jsx(Picture, { ...state, w: w, h: rows, click: click });
        const { cols, rows: sy, profile } = settings(state);
        const tools = Object.keys(jobs).filter(job => project[job]);
        const toolNames = [...tools.map(job => jobs[job][0]), 'A  Component reference', '?  Keyboard guide'];
        const hints = mini ? ['Enter open file', 'Enter  L live  F full', 'Arrows scroll', 'Arrows scroll', 'Arrows scroll', 'Enter run'] :
            ['Enter open  E editor  2 preview', 'Enter send  J tab  . +1s  C profile  Z size  L live  F full',
                'Arrows scroll  2 preview', 'Arrows scroll  End latest', 'Arrows scroll  2 preview', 'Enter run  1 files'];
        let body, status = state.notice, hint = hints[tab];
        if (page || (tab >= 2 && tab <= 4)) {
            const report = state.lastLive?.report ?? state.report;
            const split = (!page && !mini && report && w >= 80) ? 42 : 0;
            const width = w - split - 2;
            const lines = page ? page.lines.slice(0, 512).flatMap(line => [...wrap(String(line).slice(0, 1024), width)]) :
                inspectionLines(report, ['tree', 'trace', 'stats'][tab - 2], width);
            const heading = page?.title ?? titles[tab] + (state.lastLive ? ' / live' : '');
            range = Math.max(0, lines.length - h + 1);
            height = h - 1;
            body = _jsxs(Layer, { w: w, h: h, id: "details", focusable: true, autoFocus: true, focusStyle: { fg: paper, bg: ink }, accessibleLabel: heading, children: [split > 0 && _jsx(Picture, { frame: state.lastLive?.frame ?? state.frame, report: report, w: split - 1, h: h, panX: Math.floor((report.frame.cols - split + 1) / 2), panY: Math.floor((report.frame.rows - h) / 2) }), _jsx(Layer, { x: split + 1, w: width, h: h, children: _jsx(Lines, { lines, w: width, h, heading, offset: state.offset, scroll }) })] });
            if (page)
                hint = page.jump ? 'Enter jump to source   Esc back' : 'Arrows scroll   Esc back';
            status ||= page ? page.title : state.lastLive ? 'Last live frame' : 'Last capture  /  ' + profileLabel[profile];
        }
        else if (tab === 0) {
            body = _jsx(Source, { state: state, w: w, h: h, select: choose, open: open });
            status ||= (project.save ? 'Editable' : 'Read only') + '  /  ' + (fileName(state) ?? 'Empty project');
        }
        else if (tab === 1) {
            body = _jsx(Deck, { state, ctx, act, w, h });
            status ||= profileLabel[profile] + '  ' + cols + 'x' + sy + '  /  ' + (state.report?.exited ? 'App exited. R resets' : 'Step ' + state.steps.length)
                + (state.reduced ? '  /  Still' : '') + (!mini && project.samples ? '  /  G next sample' : '');
        }
        else {
            body = _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { x: 1, fg: gold, children: "Project tools" }), _jsx(List, { id: "tools", accessibleLabel: "Project tools", autoFocus: true, y: 2, h: toolNames.length, w: w, items: toolNames, selected: state.tool, onChange: ({ value }) => { state.tool = value; }, onActivate: ({ value }) => act(toolNames[value][0].toLowerCase()) }), h > 3 + toolNames.length && _jsx(Text, { x: 1, y: 3 + toolNames.length, w: w - 2, h: h - 3 - toolNames.length, wrap: "word", fg: soft, children: project.samples ? 'Test both ANSI and web. Open a project with taf studio DIR to build and package.' :
                            project.capture ? 'These actions execute local code. Qualification runs tests and both client checks before creating an archive.' :
                                'Execution is off. Reopen a trusted checkout with taf studio DIR --trust-project to build, test or package.' })] });
            status ||= 'Local only  /  ' + project.mode;
        }
        return _jsxs(Layer, { w: w, h: rows, children: [_jsx(Header, { ctx: ctx, project: project, title: project.name }), page ? _jsx(Text, { y: 1, fg: sea, children: "Output" }) :
                    _jsx(Tabs, { accessibleLabel: "Studio views", id: 'nav-' + tab, w: w, y: 1, h: 1, selected: tab, items: w < 60 ? ['1 Src', '2 Run', '3 UI', '4 Log', '5 ms', '6 Do'] : tabs, onChange: ({ value }) => select(value), onActivate: ({ value }) => select(value) }), _jsx(Layer, { y: 2, w: w, h: h, children: body }), _jsx(Status, { w: w, y: rows - 2, overflow: "ellipsis", children: ' ' + status }), _jsx(Text, { w: w, y: rows - 1, fg: soft, overflow: "clip", children: ' ' + hint + (page ? '' : mini ? '  ? Keys  Q Quit' : '   ? Keys   Q Quit') })] });
    }
    return runView(ui, render, { theme, pointer: true, async onKey({ key }) {
            const k = key.ch?.toLowerCase() ?? key.name;
            if (ctx.cols < 40 || ctx.rows < 12) {
                if (k === 'q' || k === 'escape')
                    ctx.exit();
                return;
            }
            if (state.sheet || (state.tab >= 2 && state.tab <= 4 && !state.expanded)) {
                const delta = { up: -1, down: 1, pageup: 1 - height, pagedown: height - 1, home: -range, end: range };
                if (Object.hasOwn(delta, k))
                    return void scroll(delta[k]);
                if (state.sheet) {
                    const { jump } = state.sheet;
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
            return act(k);
        } });
}
export function projectStudio(options) {
    const project = localProject(options);
    return ui => studio(ui, project);
}
export default function sampleStudio(ui) {
    return studio(ui, referenceProject());
}
