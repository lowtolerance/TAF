// Generated from stepdeck/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { interfaceTier, runView, createUndoHistory } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics';
import { CellGrid } from '../components/cell-grid.js';
import { createClock } from './clock.js';
export const midi = true;
export const share = true;
export const touchKeys = [
    { key: 'f3', label: 'Kick' }, { key: 'f4', label: 'Snare' }, { key: 'f5', label: 'Hat' }, { key: 'f6', label: 'Clap' },
    { key: 'f9', label: 'Play / stop' }, { key: 'f7', label: 'Undo' }, { key: 'f8', label: 'Redo' }, { key: 'f2', label: 'Bank' },
];
export const gamepad = {
    left: 'left', right: 'right', up: 'up', down: 'down', south: 'enter', east: 'escape',
    west: 'f7', north: 'f8', start: 'f9', select: 'f2', leftBumper: '-', rightBumper: '+',
};
// Share only the public steps and tempo. Titles, other slots, transport,
// device access and the caller's mix always belong to the local session.
function isPattern(data) {
    return data !== null && typeof data === 'object' && Object.keys(data).length === 2 &&
        Number.isInteger(data.bpm) && data.bpm >= 40 && data.bpm <= 200 &&
        Array.isArray(data.tracks) && data.tracks.length === 4 &&
        data.tracks.every(line => typeof line === 'string' && /^[.x]{16}$/.test(line));
}
// A self-contained set of short effects for exports with the audio peer installed.
export const sounds = {
    kick: { synth: { wave: 'sine', freq: 153, to: 52, slide: .045, hold: .002, decay: .246 } },
    snare: { synth: { wave: 'noise', freq: 3000, highpass: 200, hold: .004, decay: .174 } },
    hat: { synth: { wave: 'noise', freq: 3500, highpass: 5800, hold: .001, decay: .072 } },
    clap: { synth: { wave: 'noise', freq: 3200, highpass: 950, lowpass: 6000, hold: .025, decay: .143 } },
};
const lanes = Object.keys(sounds);
const colors = [11, 13, 14, 10];
const number = n => String(n + 1).padStart(2, '0');
const pattern = (name, ...lines) => ({
    name, tracks: lanes.map((_, i) => Array.from({ length: 16 }, (_, j) => lines[i]?.[j] === 'x')),
});
// Only labels cross into the picker. It owns input and returns a slot or
// undefined. It never receives the parent's audio service or mutable tracks.
function choosePattern(names, current) {
    return child => runView(child, ({ exit, cols, rows }) => {
        if (cols < 32 || rows < 10)
            return _jsx("text", { children: "Resize to 32x10 or Esc" });
        return _jsxs("box", { center: true, w: 32, h: 10, title: "Pattern bank", fg: 11, children: [_jsx("menu", { id: "patterns", x: 2, y: 1, w: 26, h: 4, defaultSelected: current, items: names.map((name, i) => number(i) + '   ' + (name || '(untitled)')), onActivate: ({ value }) => exit(value) }), _jsx("button", { id: "cancel", x: 2, y: 6, w: 10, h: 1, onActivate: () => exit(), children: "Cancel" })] });
    }, { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); } });
}
function Pads({ classic, width, height, tracks, muted, col, row, focused, ...props }) {
    const frame = new Screen(16 * width, 4 * height);
    tracks.forEach((track, r) => track.forEach((on, c) => {
        const cursor = c === col && r === row;
        const mark = (cursor ? '>' : ' ') + (on ? 'x' : '.');
        const ink = muted[r] ? 7 : colors[r];
        // The four lane inks need bright foregrounds. On classic displays use
        // their darker backgrounds with a contrasting mark and a silver cursor.
        const style = cursor && focused ? { bg: classic ? 7 : 15, fg: 0 } :
            on && classic ? { bg: muted[r] ? 4 : ink & 7, fg: muted[r] || r < 2 ? 15 : 0 } :
                on ? { bg: ink, fg: 0 } : { fg: ink, bg: Math.floor(c / 4) % 2 ? 0 : 1 };
        frame.put(c * width, r * height, mark.padEnd(width), style);
        if (height === 2)
            frame.put(c * width, r * height + 1, ' '.repeat(width), style);
    }));
    const describe = () => tracks.map((track, r) => lanes[r] + (muted[r] ? ' muted' : '') + ' hits ' +
        (track.flatMap((on, c) => on ? [c + 1] : []).join(', ') || 'none')).join('. ');
    return _jsx(CellGrid, { ...props, frame: frame, col: col, row: row, cellWidth: width, cellHeight: height, describe: describe });
}
export default async function stepdeck(ui) {
    let bank = [
        pattern('Backbeat', 'x.......x.x.....', '....x.......x...', 'x.x.x.x.x.x.x.x.'),
        pattern('Four floor', 'x...x...x...x...', '', '..x...x...x...x.', '....x.......x...'),
        pattern('Shuffle', 'x......xx.......', '....x.......x..x', 'x..xx..xx..xx..x'),
        pattern('Blank'),
    ];
    const stats = createViewDiagnostics();
    let muted = lanes.map(() => false);
    const voices = new Map();
    let slot = 0, col = 0, row = 0, bpm = 104, head = -1, showStats = false;
    const path = ui.services?.destination;
    const linked = typeof path === 'string' && /^\/stepdeck\/pattern\/([1-4])$/.exec(path);
    if (linked)
        slot = Number(linked[1]) - 1;
    const current = () => bank[slot];
    const shared = ui.services?.share?.read(isPattern);
    if (shared) {
        slot = 3;
        bank[slot] = pattern('Shared', ...shared.tracks);
        bpm = shared.bpm;
    }
    const edits = createUndoHistory({ bank, bpm, muted });
    const remember = group => edits.commit({ bank, bpm, muted }, { group });
    function restore(redo) {
        if (!(redo ? edits.canRedo : edits.canUndo))
            return;
        stop();
        const next = redo ? edits.redo() : edits.undo();
        const changed = bank.findIndex((p, i) => JSON.stringify(p) !== JSON.stringify(next.bank[i]));
        if (changed >= 0)
            slot = changed;
        ({ bank, bpm, muted } = next);
    }
    function sharePattern() {
        ui.services?.share?.open({ bpm, tracks: current().tracks.map(track => track.map(on => on ? 'x' : '.').join('')) });
    }
    function cue(r, delayMs = 0) {
        const caps = ui.capabilities;
        if (muted[r] || caps?.plain || caps?.linkQuality === 'blocked' ||
            caps?.audio.blocked || caps?.audio.muted)
            return;
        for (const handle of voices.keys())
            if (!handle.active)
                voices.delete(handle);
        const handle = ui.services?.audio?.play(lanes[r], { delayMs });
        if (handle?.active)
            voices.set(handle, r);
    }
    function silence(lane) {
        for (const [handle, r] of voices)
            if (lane === undefined || r === lane) {
                handle.stop();
                voices.delete(handle);
            }
    }
    function move(c, r) { col = c; row = r; }
    function toggle(c, r) {
        move(c, r);
        const track = current().tracks[r];
        track[c] = !track[c];
        remember();
        if (track[c] && !clock.playing)
            cue(r);
    }
    function mute() {
        muted[row] = !muted[row];
        if (muted[row])
            silence(row);
        remember();
    }
    function tempo(delta) { bpm = Math.min(200, Math.max(40, bpm + delta)); remember(); }
    let redraw, accepting = false, modal = false;
    function trigger(lane) {
        if (modal || !accepting)
            return;
        row = lane;
        cue(row);
        redraw();
    }
    const clock = createClock(() => bpm, (step, delayMs) => {
        head = step;
        current().tracks.forEach((track, r) => { if (track[head])
            cue(r, delayMs); });
        redraw();
    }, { lookAheadMs: ui.services?.audio ? 12 : 0 });
    function stop() { clock.stop(); head = -1; silence(); }
    function play() { if (clock.playing)
        stop();
    else
        clock.start(); }
    async function browse() {
        stop();
        const pick = choosePattern(bank.map(p => p.name), slot);
        edits.endGroup();
        modal = true;
        try {
            const next = await ui.push(stats.track(pick));
            if (next !== undefined)
                slot = next;
        }
        finally {
            modal = false;
        }
    }
    async function clear(ctx) {
        stop();
        modal = true;
        try {
            if (await ctx.confirm('Clear this pattern?')) {
                bank[slot] = pattern(current().name);
                remember();
            }
        }
        finally {
            modal = false;
        }
    }
    const finish = ctx => ctx.exit({ bank, slot, bpm, muted });
    const tooSmall = ctx => ctx.cols < 40 || ctx.rows < 16;
    function render(ctx) {
        redraw = ctx.invalidate;
        accepting = !tooSmall(ctx);
        if (ctx.focused !== 'name')
            edits.endGroup();
        if (!accepting)
            return _jsx("text", { children: "Resize to 40x16 or Esc" });
        const classic = interfaceTier(ui.capabilities) === 0;
        const w = Math.min(4, Math.floor((ctx.cols - 8) / 16)), h = ctx.rows >= 20 ? 2 : 1;
        const width = 6 + w * 16, y = 4 + h * 4;
        const selected = lanes[row].toUpperCase() + ' ' + number(col) +
            (current().tracks[row][col] ? ' ON' : ' OFF') + (muted[row] ? ' MUTED' : '');
        const data = showStats && stats.snapshot();
        const footer = data
            ? 'Frames ' + data.frames + '  p95 ' + data.p95Ms.toFixed(1) + 'ms  Banks ' + data.completed
            : 'Arrows + Enter   P Play   F2 Bank' +
                (width >= 48 && !ui.services?.audio ? '   SILENT' : '');
        return _jsxs("box", { center: true, kind: "double", title: "STEPDECK  /  16", w: width + 2, h: y + 8, fg: 11, children: [_jsx("text", { x: 0, y: 0, w: 5, h: 1, fg: 8, children: number(slot) }), _jsx("input", { id: "name", x: 6, y: 0, w: 17, h: 1, fg: 15, maxLength: 16, value: current().name, placeholder: "Pattern name", onChange: ({ value }) => { current().name = value; remember('name'); }, onActivate: () => ctx.focus('pads') }), _jsxs("text", { x: width - 8, y: 0, w: 8, h: 1, fg: 14, children: [bpm, " BPM"] }), Array.from({ length: 16 }, (_, c) => _jsx("text", { x: 6 + w * c, y: 2, w: w, h: 1, fg: c === head ? 0 : c % 4 ? 7 : 15, bg: c === head ? (classic ? 6 : 14) : 0, children: (c === head ? '*' : ' ') + (c % 4 ? ' e+a'[c % 4] : c / 4 + 1) })), lanes.map((name, r) => _jsx("text", { x: 0, y: 3 + h * r, h: 1, w: 6, fg: muted[r] ? 8 : colors[r], children: name.toUpperCase() + (muted[r] ? '-' : '') })), _jsx(Pads, { classic: classic, id: "pads", x: 6, y: 3, width: w, height: h, tracks: current().tracks, muted: muted, col: col, row: row, focused: !ctx.focused || ctx.focused === 'pads', onMove: move, onActivate: toggle, onWheel: delta => tempo(-delta) }), _jsx("text", { y: y, w: width, h: 1, fg: colors[row], children: selected }), _jsx("text", { x: width - 12, y: y, w: 12, h: 1, fg: 15, children: head < 0 ? 'STOPPED' : 'PLAYING ' + number(head) }), _jsxs("row", { y: y + 1, h: 1, gap: 1, children: [_jsx("button", { id: "play", fg: 10, onActivate: play, children: clock.playing ? 'Stop' : 'Play' }), _jsx("button", { id: "bank", onActivate: browse, children: "Bank" }), _jsx("button", { id: "slower", onActivate: () => tempo(-1), children: "-" }), _jsx("button", { id: "faster", onActivate: () => tempo(1), children: "+" }), _jsx("button", { id: "mute", onActivate: mute, children: "Mute" })] }), _jsxs("row", { y: y + 2, h: 1, gap: 1, children: [_jsx("button", { id: "undo", onActivate: () => restore(false), children: "Undo" }), _jsx("button", { id: "redo", onActivate: () => restore(true), children: "Redo" }), ui.services?.share && _jsx("button", { id: "share", onActivate: sharePattern, children: "Share" })] }), _jsxs("row", { y: y + 3, h: 1, gap: 1, children: [_jsx("button", { id: "clear", fg: 12, onActivate: () => clear(ctx), children: "Clear" }), _jsx("button", { id: "stats", onActivate: () => { showStats = !showStats; }, children: "Stats" }), _jsx("button", { id: "exit", onActivate: () => finish(ctx), children: "Exit" })] }), _jsx("text", { y: y + 5, w: width, h: 1, fg: 7, children: footer })] });
    }
    const off = ui.services?.midi?.subscribe(event => {
        if (event.type !== 'noteon' || event.velocity === 0)
            return;
        const lane = [36, 38, 42, 39].indexOf(event.note);
        if (lane >= 0)
            trigger(lane);
    });
    try {
        return await runView(ui, render, { pointer: true, initialFocus: 'pads', onFrame: stats.onFrame,
            onResize(ctx) { if (tooSmall(ctx))
                stop(); },
            onKey({ key }, ctx) {
                if (key.name === 'escape')
                    return finish(ctx);
                if (tooSmall(ctx))
                    return;
                if (key.name === 'f2')
                    return browse();
                if (/^f[3-6]$/.test(key.name))
                    return trigger(Number(key.name[1]) - 3);
                if (key.name === 'f7' || (key.ctrl && key.name === 'z'))
                    return restore(false);
                if (key.name === 'f8' || (key.ctrl && key.name === 'y'))
                    return restore(true);
                if (key.name === 'f9')
                    return play();
                if (key.name !== 'char' || ctx.focused === 'name' || key.ctrl || key.alt)
                    return;
                switch (key.ch.toLowerCase()) {
                    case 'p':
                    case ' ':
                        play();
                        break;
                    case 'm':
                        mute();
                        break;
                    case 'u':
                        restore(false);
                        break;
                    case 'r':
                        restore(true);
                        break;
                    case 's':
                        sharePattern();
                        break;
                    case '+':
                        tempo(1);
                        break;
                    case '-':
                        tempo(-1);
                        break;
                }
            },
        });
    }
    finally {
        accepting = false;
        off?.();
        stop();
    }
}
