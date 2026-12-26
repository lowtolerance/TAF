// Generated from studio/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Column, Panel, Row, Timeline, confirm, runView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { blankFrame, boxPoints, drawable, entries, exportJsx, fillPoints, frameAt, frameTimes, insertFrame, limits, linePoints, loadProject, moveFrame, paint, playheadTrack, removeFrame, saveProject, setHold, timelineBlocks, tracksFor, } from './model.js';
import { sampleProject } from './sample.js';
const tools = ['Draw', 'Line', 'Box', 'Fill', 'Erase', 'Pick', 'Text'];
const hints = {
    Draw: 'Click or Space to draw. V keeps the pen down while you move.',
    Line: 'Click each point of the line. Esc ends it.',
    Box: 'Click two opposite corners.',
    Fill: 'Click a region to fill it.',
    Erase: 'Click or Space to erase.',
    Pick: 'Click a cell to copy its character and colors.',
    Text: 'Click a cell and type. Esc returns to Draw.',
};
const glyphs = [...('█▓▒░▀▄▌▐■·•∙°≡±≈' +
        '─│┌┐└┘├┤┬┴┼═║╔╗╚' +
        '╝╠╣╦╩╬↑↓→←▲▼►◄♦♥' +
        '♣♠○◘☺☻♪♫☼*+-=/\\|' +
        '#@$%&.:;\'"!?<>()')];
const panel = 18, inside = 16;
const minimum = { cols: 80, rows: 24 };
const wrap = (n, size) => (n + size) % size;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
function ToolPicker({ selected, pen, onPick, onPen }) {
    const frame = new Screen(inside, 4), labels = [...tools, 'Pen down'];
    labels.forEach((label, i) => {
        const on = i === tools.length ? pen : i === selected;
        frame.put(i % 2 * 8, Math.floor(i / 2), (i < tools.length ? `${i + 1} ${label}` : label).padEnd(8), on ? { fg: 0, bg: 6 } : { fg: 7 });
    });
    return _jsx("surface", { id: "tools", frame: frame, describe: () => `Tool ${tools[selected]}`, onPointer: e => {
            if (e.action !== 'click')
                return false;
            const index = e.row * 2 + Math.floor(e.col / 8);
            if (index < tools.length)
                onPick(index);
            else
                onPen();
        } });
}
function Swatches({ id, label, value, none, onPick }) {
    const frame = new Screen(inside, 2);
    frame.put(0, 0, label, { fg: 7 });
    if (none)
        frame.put(11, 0, ' none', value === -1 ? { fg: 0, bg: 6 } : { fg: 8 });
    else
        frame.put(11, 0, '     ', { bg: value });
    for (let i = 0; i < 16; i++)
        frame.put(i, 1, i === value ? '♦' : ' ', { bg: i, fg: i === 7 || i > 8 ? 0 : 15 });
    return _jsx("surface", { id: id, frame: frame, describe: () => `${label} color ${value === -1 ? 'none' : value}`, onPointer: e => {
            if (e.action === 'wheel')
                onPick(none ? wrap(value + 1 + e.deltaRows, 17) - 1 : wrap(value + e.deltaRows, 16));
            else if (e.row === 1)
                onPick(e.col);
            else if (none && e.col >= 11)
                onPick(-1);
        } });
}
function GlyphPicker({ glyph, fg, bg, onPick }) {
    const frame = new Screen(inside, 6), selected = glyphs.indexOf(glyph);
    frame.put(0, 0, 'Brush  g/G', { fg: 7 });
    frame.put(12, 0, glyph.repeat(4), { fg, bg });
    glyphs.forEach((ch, i) => frame.put(i % 16, 1 + Math.floor(i / 16), ch, i === selected ? { fg: 11, bg: 4 } : { fg: 15 }));
    return _jsx("surface", { id: "glyphs", frame: frame, describe: () => `Brush ${glyph}`, onPointer: e => {
            if (e.action === 'wheel')
                onPick(glyphs[wrap(selected + e.deltaRows, glyphs.length)]);
            else if (e.row)
                onPick(glyphs[(e.row - 1) * 16 + e.col]);
        } });
}
function FrameStrip({ project, current, blocks, width, onPick }) {
    const frame = new Screen(width, 3);
    blocks.forEach(({ x, w }, i) => {
        const style = i === current ? { fg: 0, bg: 6 } : { fg: 15, bg: i % 2 ? 8 : 4 };
        const number = String(i + 1), hold = String(project.frames[i].ms);
        frame.fill(x, 1, w, 2, ' ', style);
        if (number.length <= w)
            frame.put(x, 1, number, style);
        if (hold.length < w)
            frame.put(x, 2, hold, style);
    });
    return _jsx("surface", { id: "frames", frame: frame, onPointer: e => onPick(e), describe: () => project.frames[current]
            ? `Frame ${current + 1} of ${project.frames.length}, ${project.frames[current].ms} milliseconds` : 'Frames' });
}
const sourceView = source => ui => {
    const lines = source.split('\n');
    let top = 0;
    const scroll = (by, page) => {
        const next = clamp(top + by, 0, Math.max(0, lines.length - page));
        if (next === top)
            return false;
        top = next;
        return true;
    };
    return runView(ui, ({ cols, rows }) => {
        const page = Math.max(1, rows - 3);
        return _jsxs(Panel, { w: cols, h: rows, title: "Exported JSX", kind: "single", fg: 8, titleStyle: { fg: 7 }, children: [_jsx(Column, { id: "source", focusable: true, focusStyle: {}, h: page, fg: 15, onScroll: ({ deltaRows }) => scroll(deltaRows * 3, page), children: lines.slice(top, top + page).map(line => _jsx("text", { h: 1, overflow: "clip", children: line })) }), _jsx("text", { y: page, h: 1, fg: 11, children: "Up, Down, Page Up, Page Down   Esc back" })] });
    }, { pointer: true, onKey({ key }, { rows, exit }) {
            const page = Math.max(1, rows - 3);
            if (key.name === 'escape' || key.ch === 'q')
                exit();
            else if (key.name === 'pageup')
                scroll(-page, page);
            else if (key.name === 'pagedown')
                scroll(page, page);
        } });
};
/**
 * The host may grant open (project JSON), save(json) and exportJsx(source, name).
 * The last two return a short label for the status line. Nothing else leaves the app.
 */
export default function studio(ui) {
    const { open, save, exportJsx: writeJsx } = ui.services ?? {};
    let project = open === undefined ? sampleProject() : loadProject(open);
    let saved = project, history = [project], step = 0;
    let current = 0, x = Math.floor(project.cols / 2), y = Math.floor(project.rows / 2);
    let tool = 0, glyph = '█', fg = 15, bg = -1;
    let anchor, pen = false, onion = false, status = hints.Draw;
    // The preview owns no clock. TAF plays `spec` and keeps the playhead.
    let preview, revision = 0;
    const frame = () => project.frames[current];
    const cell = (px, py) => {
        const { ch, fg: ink, bg: paper } = frame(), i = py * project.cols + px;
        return { ch: ch[i], fg: ink[i], bg: paper[i] };
    };
    function commit(next) {
        if (next === project)
            return false;
        history = [...history.slice(Math.max(0, step - 198), step + 1), next];
        step = history.length - 1;
        project = next;
        return true;
    }
    function travel(by) {
        if (!history[step + by]) {
            status = by < 0 ? 'Nothing to undo' : 'Nothing to redo';
            return;
        }
        step += by;
        project = history[step];
        current = Math.min(current, project.frames.length - 1);
        anchor = undefined;
        status = by < 0 ? 'Undone' : 'Redone';
    }
    function stamp(points, brush = { ch: glyph, fg, bg }) {
        commit(paint(project, current, points.map(point => ({ ...point, ...brush }))));
    }
    function moveTo(nx, ny) {
        x = clamp(nx, 0, project.cols - 1);
        y = clamp(ny, 0, project.rows - 1);
    }
    function choose(index) {
        tool = index;
        anchor = undefined;
        if (tool !== 0 && tool !== 4)
            pen = false;
        status = hints[tools[tool]];
    }
    function togglePen() {
        if (tool !== 0 && tool !== 4)
            choose(0);
        pen = !pen;
        if (pen)
            use();
        status = pen ? 'Pen down. Move with the arrows. V lifts it.' : 'Pen up';
    }
    function use() {
        const here = { x, y };
        switch (tools[tool]) {
            case 'Draw':
                stamp([here]);
                break;
            case 'Erase':
                stamp([here], { ch: ' ', fg: 7, bg: -1 });
                break;
            case 'Fill':
                stamp(fillPoints(project, frame(), x, y));
                break;
            case 'Line':
                stamp(anchor ? linePoints(anchor.x, anchor.y, x, y) : [here]);
                anchor = here;
                break;
            case 'Box':
                if (anchor)
                    stamp(boxPoints(anchor.x, anchor.y, x, y));
                anchor = anchor ? undefined : here;
                status = anchor ? 'Now click the opposite corner.' : hints.Box;
                break;
            case 'Pick': {
                const picked = cell(x, y);
                glyph = picked.ch;
                fg = picked.fg === -1 ? 7 : picked.fg;
                bg = picked.bg;
                choose(0);
                status = `Picked ${glyph === ' ' ? 'a blank' : glyph}. Back to Draw.`;
            }
        }
    }
    function edit(next, index = current) {
        if (!commit(next))
            return false;
        current = clamp(index, 0, project.frames.length - 1);
        anchor = undefined;
        return true;
    }
    function add(copy) {
        const next = copy ? frame() : blankFrame(project.cols, project.rows, frame().ms);
        status = edit(insertFrame(project, current + 1, next), current + 1)
            ? (copy ? 'Copied the frame' : 'Added a blank frame') : `A project holds up to ${limits.frames} frames`;
    }
    function remove() {
        status = edit(removeFrame(project, current)) ? 'Deleted the frame. Z brings it back.' : 'Keep at least one frame';
    }
    function select(index) {
        current = wrap(index, project.frames.length);
        anchor = undefined;
    }
    function play() {
        preview = { paused: false };
        revision++;
        anchor = undefined;
        pen = false;
        status = 'Space pauses. Click the frames to scrub. Esc edits.';
    }
    function stop(motion) {
        const player = motion.get('preview');
        if (preview.paused && player)
            current = frameAt(project, playhead(player));
        preview = undefined;
        status = hints[tools[tool]];
    }
    function playhead(player) {
        const { total } = frameTimes(project);
        return project.loop ? wrap(player.positionMs % total, total) : player.positionMs;
    }
    function pause(motion) {
        const player = motion.get('preview');
        if (player?.status === 'playing')
            player.pause();
        else if (player?.status === 'paused')
            player.resume();
        else
            return play();
        preview.paused = player.status === 'paused';
        status = preview.paused ? 'Paused. Left and right step. Esc edits this frame.' : 'Playing';
    }
    function scrub(motion, index) {
        const player = motion.get('preview');
        if (!player || !['playing', 'paused'].includes(player.status)) {
            stop(motion);
            select(index);
            return;
        }
        player.pause();
        player.seek(frameTimes(project).starts[index]);
        preview.paused = true;
        status = `Paused on frame ${index + 1}`;
    }
    const nudge = (motion, by) => {
        const player = motion.get('preview');
        if (player)
            scrub(motion, wrap(frameAt(project, playhead(player)) + by, project.frames.length));
    };
    async function store() {
        if (!save) {
            status = 'This host has no place to save. Run npm run studio in a terminal.';
            return;
        }
        const target = project;
        try {
            const label = await save(saveProject(target));
            saved = target;
            status = `Saved ${label}`;
        }
        catch (error) {
            status = `Not saved. ${error.message}`;
        }
    }
    async function publish() {
        const source = exportJsx(project);
        if (!writeJsx)
            return ui.push(sourceView(source));
        try {
            status = `Exported ${await writeJsx(source, project.name)}`;
        }
        catch (error) {
            status = `Not exported. ${error.message}`;
        }
    }
    async function quit(exit) {
        if (project === saved || await confirm(ui, 'Leave without saving?', { title: 'Studio', accept: 'Leave', cancel: 'Stay' }))
            exit(project);
    }
    // A detached picture of the frame plus everything that only helps editing.
    function editable() {
        const { cols, rows } = project, view = new Screen(cols, rows);
        view.restore({ ...frame(), fg: Int32Array.from(frame().fg), bg: Int32Array.from(frame().bg),
            at: Uint8Array.from(frame().at) });
        if (onion && project.frames.length > 1) {
            const ghost = project.frames[wrap(current - 1, project.frames.length)];
            for (let i = 0; i < view.ch.length; i++) {
                if (view.ch[i] === ' ' && view.bg[i] === -1 && ghost.ch[i] !== ' ') {
                    view.ch[i] = ghost.ch[i];
                    view.fg[i] = 8;
                }
            }
        }
        if (anchor) {
            const points = tools[tool] === 'Box' ? boxPoints(anchor.x, anchor.y, x, y) : linePoints(anchor.x, anchor.y, x, y);
            for (const point of points)
                view.set(point.x, point.y, glyph, fg, bg);
        }
        const i = y * cols + x;
        // Reversing a full block hides it. Mark the cursor with fixed colors.
        view.set(x, y, view.ch[i] === ' ' || view.ch[i] === '█' ? '+' : view.ch[i], 0, 14);
        return view;
    }
    return runView(ui, ({ cols, rows, motion, focus, exit }) => {
        if (cols < minimum.cols || rows < minimum.rows)
            return _jsxs("text", { fg: 11, children: ["Studio needs ", minimum.cols, "x", minimum.rows, ". Resize, or press Q to quit."] });
        const help = rows > minimum.rows, height = rows - (help ? 9 : 8), width = cols - panel;
        const vw = width - 2, vh = height - 2, strip = cols - 2;
        // Center a small canvas. Pan a large one to keep the cursor in view.
        const pan = (size, room, at) => size <= room ? Math.floor((room - size) / 2) : -clamp(at - Math.floor(room / 2), 0, size - room);
        const left = pan(project.cols, vw, x), top = pan(project.rows, vh, y);
        const blocks = timelineBlocks(project, strip), { total } = frameTimes(project);
        const act = fn => async () => {
            await fn();
            focus('canvas');
        };
        const actions = [
            ['play', preview ? 'Stop' : 'Play', () => preview ? stop(motion) : play()],
            ['new', 'New', () => add(false)], ['copy', 'Copy', () => add(true)], ['delete', 'Delete', remove],
            ['undo', 'Undo', () => travel(-1)], ['redo', 'Redo', () => travel(1)],
            ['save', 'Save', store], ['export', 'Export', publish], ['quit', 'Quit', () => quit(exit)],
        ];
        function point(event) {
            if (preview) {
                if (event.action === 'click')
                    stop(motion);
                return;
            }
            if (event.action === 'wheel') {
                glyph = glyphs[wrap(glyphs.indexOf(glyph) + event.deltaRows, glyphs.length)];
                status = `Brush ${glyph}`;
                return;
            }
            const from = { x, y };
            moveTo(event.col, event.row);
            // Some terminals keep Shift for text selection, so Line is also a tool.
            if (event.shift && tools[tool] === 'Draw')
                stamp(linePoints(from.x, from.y, x, y));
            else
                use();
        }
        const stage = preview
            ? _jsx("surface", { id: "canvas", x: left, y: top, focusable: true, focusStyle: {}, frame: frame(), frames: project.frames, onPointer: point, describe: () => `Preview of ${project.frames.length} frames` })
            : _jsx("surface", { id: "canvas", x: left, y: top, focusable: true, focusStyle: {}, frame: editable(), onPointer: point, onKey: draw, describe: () => `Canvas ${project.cols} by ${project.rows}. Cursor ${x + 1},${y + 1} on ${cell(x, y).ch}` });
        const body = _jsxs(Column, { w: cols, h: rows, fg: 7, children: [_jsxs(Row, { h: 1, children: [_jsx("text", { fg: 11, children: " TAF STUDIO " }), _jsxs("text", { fg: 15, children: [project.name, project === saved ? '' : ' *'] }), _jsxs("text", { grow: 1, align: "end", fg: 7, children: [project.cols, "x", project.rows, "  ", x + 1, ",", y + 1, " "] })] }), _jsxs(Row, { h: height, children: [_jsx(Panel, { w: width, h: height, kind: "single", fg: preview ? 11 : 8, titleStyle: { fg: preview ? 11 : 7 }, title: preview ? 'Preview' : `Frame ${current + 1}${onion ? ' + onion skin' : ''}`, children: stage }), _jsx(Panel, { w: panel, h: height, kind: "single", fg: 8, titleStyle: { fg: 7 }, title: "Tools", children: _jsxs(Column, { children: [_jsx(ToolPicker, { selected: tool, pen: pen, onPick: choose, onPen: togglePen }), _jsx(Swatches, { id: "ink", label: "Ink  c/C", value: fg, onPick: value => { fg = value; } }), _jsx(Swatches, { id: "paper", label: "Paper b/B", none: true, value: bg, onPick: value => { bg = value; } }), _jsx(GlyphPicker, { glyph: glyph, fg: fg, bg: bg, onPick: value => { glyph = value; } })] }) })] }), _jsxs(Panel, { h: 5, kind: "single", fg: 8, titleStyle: { fg: 7 }, title: `${project.frames.length} frame${project.frames.length === 1 ? '' : 's'}, ${total} ms, ${project.loop ? 'loop' : 'once'}, entry ${project.entry}`, children: [_jsx(FrameStrip, { project: project, current: preview ? -1 : current, blocks: blocks, width: strip, onPick: e => {
                                const index = e.action === 'wheel' ? undefined : blocks.findLastIndex(block => block.x <= e.col);
                                if (preview)
                                    index === undefined ? nudge(motion, e.deltaRows) : scrub(motion, index);
                                else
                                    select(index ?? current + e.deltaRows);
                            } }), _jsx("text", { id: "playhead", w: 1, h: 1, x: preview ? 0 : blocks[current].x, fg: 11, children: "\u25BC" })] }), _jsx(Row, { h: 1, children: actions.map(([id, label, run]) => _jsx(Button, { id: id, fg: 14, onActivate: act(run), children: label }, id)) }), _jsxs("text", { h: 1, fg: 15, overflow: "ellipsis", children: [" ", status] }), help && _jsxs("text", { h: 1, fg: 7, overflow: "ellipsis", children: [" [ ] frame  - = hold  ", '{ }', " move  P play  O onion  L loop  E entry  Z/Y undo/redo"] })] });
        if (!preview)
            return body;
        const spec = { id: 'preview', loop: project.loop,
            tracks: [...tracksFor(project, 'canvas'), playheadTrack(project, 'playhead', blocks)] };
        return _jsx(Timeline, { spec: spec, revision: `${revision}:${strip}`, children: body });
    }, {
        pointer: true, initialFocus: 'canvas',
        async onKey({ key }, { cols, rows, motion, exit }) {
            if (key.name === 'escape') {
                if (preview)
                    stop(motion);
                else if (anchor) {
                    anchor = undefined;
                    status = hints[tools[tool]];
                }
                else if (pen) {
                    pen = false;
                    status = 'Pen up';
                }
                else if (tool !== 0)
                    choose(0);
                else
                    await quit(exit);
                return;
            }
            if (key.ctrl && key.name === 's')
                return store();
            const ch = key.ch;
            if (ch === 'q')
                return quit(exit);
            if (cols < minimum.cols || rows < minimum.rows)
                return;
            if (ch === 's')
                return store();
            if (ch === 'j')
                return publish();
            if (ch === 'p')
                return preview ? stop(motion) : play();
            if (preview) {
                if (ch === ' ' || key.name === 'enter')
                    pause(motion);
                else if (key.name === 'left' || key.name === 'right')
                    nudge(motion, key.name === 'left' ? -1 : 1);
                return;
            }
            switch (ch) {
                case 'c':
                    fg = wrap(fg + 1, 16);
                    break;
                case 'C':
                    fg = wrap(fg - 1, 16);
                    break;
                case 'b':
                    bg = wrap(bg + 2, 17) - 1;
                    break;
                case 'B':
                    bg = wrap(bg, 17) - 1;
                    break;
                case 'g':
                case 'G':
                    glyph = glyphs[wrap(glyphs.indexOf(glyph) + (ch === 'g' ? 1 : -1), glyphs.length)];
                    break;
                case 'v':
                    togglePen();
                    break;
                case 'n':
                    add(false);
                    break;
                case 'd':
                    add(true);
                    break;
                case 'x':
                    remove();
                    break;
                case 'z':
                    travel(-1);
                    break;
                case 'y':
                    travel(1);
                    break;
                case '[':
                    select(current - 1);
                    break;
                case ']':
                    select(current + 1);
                    break;
                case '{':
                    edit(moveFrame(project, current, current - 1), current - 1);
                    break;
                case '}':
                    edit(moveFrame(project, current, current + 1), current + 1);
                    break;
                case '-':
                    edit(setHold(project, current, frame().ms - 10));
                    break;
                case '=':
                case '+':
                    edit(setHold(project, current, frame().ms + 10));
                    break;
                case 'o':
                    onion = !onion;
                    status = onion ? 'Blank cells show the previous frame' : 'Onion skin off';
                    break;
                case 'l':
                    edit({ ...project, loop: !project.loop });
                    break;
                case 'e':
                    edit({ ...project, entry: entries[wrap(entries.indexOf(project.entry) + 1, entries.length)] });
                    break;
                default:
                    if (ch >= '1' && ch <= String(tools.length))
                        choose(Number(ch) - 1);
            }
        },
    });
    // Canvas keys run first, so typing in Text mode never triggers a shortcut.
    function draw(event) {
        const { name, ch, ctrl } = event.key;
        const moves = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], home: [-project.cols, 0], end: [project.cols, 0],
            pageup: [0, -project.rows], pagedown: [0, project.rows] };
        const typing = tools[tool] === 'Text';
        if (moves[name]) {
            moveTo(x + moves[name][0], y + moves[name][1]);
            if (pen)
                use();
        }
        else if (typing && name === 'char' && !ctrl) {
            if (drawable(ch)) {
                stamp([{ x, y }], { ch, fg, bg });
                moveTo(x + 1, y);
            }
            else
                status = 'That character does not fit in one cell';
        }
        else if (typing && name === 'backspace') {
            moveTo(x - 1, y);
            stamp([{ x, y }], { ch: ' ', fg: 7, bg: -1 });
        }
        else if (typing && name === 'enter') {
            moveTo(0, y + 1);
        }
        else if (name === 'enter' || ch === ' ')
            use();
        else
            return;
        event.preventDefault();
    }
}
