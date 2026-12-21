// Generated from tinycode/gallery.jsx with npm run build:jsx.
import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
import { ListState } from '@lowtolerance/taf/ui/list';
import { draw } from '@lowtolerance/taf/ui/draw';
import { Screen } from '@lowtolerance/taf/term/screen';
import { charWidth, truncate } from '@lowtolerance/taf/term/width';
import { demos } from './demos.js';
import { FPS, FRAMES, WIDTH, HEIGHT, MAX_BYTES, renderFrame } from './engine.js';
import { createPlayer } from './player.js';
const cols = WIDTH + 2, rows = HEIGHT + 4;
const cyan = 14, white = 15, gold = 11, gray = 7;
const digits = (n, width = 2) => String(n).padStart(width, '0');
const logo = [
    '▀█▀ █ █▄ █ █ █  █▀▀ █▀█ █▀▄ █▀▀',
    ' █  █ █ ▀█  █   █   █ █ █ █ █▀ ',
    ' ▀  ▀ ▀  ▀  ▀   ▀▀▀ ▀▀▀ ▀▀  ▀▀▀',
];
function present(ui, view) {
    const { screen } = ui;
    screen.hideCursor();
    screen.clear();
    if (ui.cols < cols || ui.rows < rows) {
        draw(screen, _jsxs("text", { fg: gold, children: ["Resize to ", cols, "x", rows, " or press Q"] }));
    }
    else {
        draw(screen, view, {
            x: Math.floor((ui.cols - cols) / 2), y: Math.floor((ui.rows - rows) / 2), w: cols, h: rows,
        });
    }
}
// Keep a bright point even when a thin curve misses the thumbnail's sample grid.
function thumbnail(demo) {
    const image = renderFrame(demo, 16);
    const tile = new Screen(30, 9);
    tile.clear({ bg: 0 });
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            const { ch, fg, bg } = image.get(x, y);
            if (ch !== ' ' || bg !== 0)
                tile.set(Math.floor(x * tile.cols / WIDTH), Math.floor(y * tile.rows / HEIGHT), ch, fg, bg);
        }
    }
    return tile;
}
function Shelf({ list }) {
    return _jsxs(_Fragment, { children: [logo.map((line, y) => _jsx("text", { y: y, x: 1, fg: y === 2 ? 6 : cyan, children: line })), _jsx("text", { y: 0, w: 65, align: "end", fg: white, children: "TEXTMODE GALLERY" }), _jsxs("text", { y: 2, w: 65, align: "end", fg: gray, children: [WIDTH, "x", HEIGHT, " cells   /   ", FRAMES / FPS, "s loops"] }), _jsx("text", { y: 4, x: 1, fg: gold, children: "SELECT A SKETCH" }), _jsxs("text", { y: 4, w: 65, align: "end", fg: gold, children: [digits(list.sel + 1), " / ", digits(demos.length)] }), demos.slice(list.top, list.top + 2).map((demo, i) => {
                const selected = list.top + i === list.sel;
                return _jsxs("box", { x: 34 * i, y: 6, w: 32, h: 13, kind: selected ? 'double' : 'single', fg: selected ? cyan : 8, title: truncate(demo.name, 25), titleStyle: { fg: selected ? white : gray }, children: [_jsx("surface", { frame: thumbnail(demo) }), _jsx("text", { y: 10, x: 1, fg: selected ? gold : gray, children: selected ? '> Play' : ' ' }), _jsxs("text", { y: 10, w: 29, align: "end", fg: gray, children: [demo.bytes, " / ", MAX_BYTES, " B"] })] });
            }), _jsx("text", { y: 20, fg: white, align: "center", children: "Arrows select    Enter play    S source    Q quit" })] });
}
function Playback({ demo, frame, f, paused, fps }) {
    return _jsxs(_Fragment, { children: [_jsx("text", { x: 1, fg: cyan, children: "TINYCODE" }), _jsx("text", { x: 12, fg: white, children: truncate(demo.name, 22) }), _jsxs("text", { align: "end", w: 65, fg: paused ? gold : cyan, children: [demo.bytes, " B   ", fps, " fps   ", paused ? 'HOLD' : 'PLAY', " ", digits(f, 3)] }), _jsx("box", { y: 1, w: cols, h: HEIGHT + 2, kind: "single", fg: 8, fillInside: false, children: _jsx("surface", { frame: frame }) }), _jsx("text", { x: 1, y: rows - 1, fg: gray, children: "Space pause  \u2190\u2192 step  S code  N next  R reset  L rate  Esc back" })] });
}
export function paintPlayer(ui, state) {
    present(ui, _jsx(Playback, { ...state }));
}
// Never parse terminal escapes, pipe codes or template variables from source.
function wrap(source, width) {
    const lines = [''];
    let x = 0;
    for (const glyph of source) {
        const size = charWidth(glyph);
        if (glyph === '\n' || x + size > width) {
            lines.push('');
            x = 0;
        }
        if (glyph !== '\n') {
            lines[lines.length - 1] += glyph;
            x += size;
        }
    }
    return lines;
}
async function sourceView(ui) {
    const { demo, f } = ui.services;
    const lines = wrap(demo.source, WIDTH - 4);
    let top = 0;
    for (;;) {
        present(ui, _jsxs(_Fragment, { children: [_jsxs("text", { x: 1, fg: cyan, children: ["SOURCE   /   ", truncate(demo.name, 25)] }), _jsxs("text", { w: 65, align: "end", fg: gold, children: [demo.bytes, " / ", MAX_BYTES, " bytes"] }), _jsxs("box", { y: 1, w: cols, h: HEIGHT + 2, kind: "single", fg: 8, children: [_jsxs("text", { x: 2, y: 1, fg: gray, children: ["By ", truncate(demo.credit, 30)] }), _jsxs("text", { w: 62, y: 1, align: "end", fg: gray, children: ["Frame ", digits(f, 3)] }), lines.slice(top, top + 9).map((line, i) => _jsx("text", { x: 2, y: 3 + i, fg: white, children: line })), _jsx("text", { x: 2, y: 13, fg: cyan, children: "p(x, y, glyph, fg, bg=0)   Plot one cell" }), _jsx("text", { x: 2, y: 14, fg: gray, children: "w h   Size       f   Frame       t   Seconds" }), _jsx("text", { x: 2, y: 15, fg: gray, children: "S C   Sin, cos   a   Loop angle in radians" })] }), _jsxs("text", { y: rows - 1, w: cols - 1, align: "center", fg: white, children: [lines.length > 9 ? 'Up/down scroll    ' : '', "Esc back"] })] }));
        ui.flush();
        const key = await ui.key();
        if (key.name === 'escape' || key.name === 'enter' || ['s', 'q'].includes(key.ch?.toLowerCase()))
            return;
        if (key.name === 'up')
            top = Math.max(0, top - 1);
        if (key.name === 'down' && top + 9 < lines.length)
            top++;
    }
}
const player = createPlayer({ paint: paintPlayer, source: sourceView });
export async function gallery(ui) {
    const list = new ListState();
    for (;;) {
        list.clamp(demos.length, 2);
        present(ui, _jsx(Shelf, { list: list }));
        ui.flush();
        const key = await ui.key();
        const ch = key.ch?.toLowerCase();
        if (key.name === 'escape' || ch === 'q')
            return list.sel;
        if (ui.cols < cols || ui.rows < rows)
            continue;
        if (key.name === 'enter') {
            list.sel = await ui.push(player, { index: list.sel });
        }
        else if (ch === 's') {
            await ui.push(sourceView, { demo: demos[list.sel], f: 16 });
        }
        else {
            const name = key.name === 'left' ? 'up' : key.name === 'right' ? 'down' : key.name;
            list.key({ name }, demos.length, 2);
        }
    }
}
