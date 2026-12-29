// Generated from studio/devices.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { setTimeout as wait } from 'node:timers/promises';
import { Button, Layer, Panel, Row, Status, Surface, Text, prepareFrame, runView } from '@lowtolerance/taf';
import { deviceKey, deviceProfiles, simulateFrame } from '@lowtolerance/taf/embedded';
import { studioKey } from './preview.js';
const controls = {
    up: 'up', down: 'down', left: 'left', right: 'right', enter: 'select', backspace: 'back',
    tab: 'next', backtab: 'previous', '-': 'ccw', '+': 'cw', '=': 'cw',
};
const buttons = [
    [['up', 'Up'], ['down', 'Down']],
    [['left', 'Left'], ['right', 'Right']],
    [['select', 'Select'], ['back', 'Back']],
    [['previous', 'Prev'], ['next', 'Next']],
    [['ccw', '- Dial'], ['cw', '+ Dial']],
];
const short = { left: '<', up: '^', down: 'v', right: '>', select: 'OK', cw: '+', ccw: '-' };
// Each label needs four cells for its button and one separator before the next.
const stripWidth = deviceProfiles.reduce((sum, p) => sum + p.label.length + 5, -1);
const align = (room, span, offset) => room >= span ? Math.floor((room - span) / 2) : -Math.min(offset, span - room);
const palette = p => p.mono ? 'Mono' : p.display.color === 'truecolor' ? 'RGB' : p.display.color + ' colors';
// Switching profiles starts a new worker. Await teardown before requesting
// another slot, including on a hosted Studio with one slot per author.
export async function simulateDevices(ui, project, still, theme) {
    let index = 0;
    while (index !== undefined) {
        ui.signal.throwIfAborted();
        index = await runDevice(ui, project, still, theme, index);
    }
}
async function runDevice(ui, project, still, theme, index) {
    const device = deviceProfiles[index];
    const { cols, rows, width, height, display, label, bytesPerCell } = device;
    const reducedMotion = still || device.reducedMotion;
    const { base, selected, button, status, title, box } = theme;
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, ui.signal]);
    let view, report, frame, readyAt = 0, count = 0, changed = 0, panX = 0, panY = 0, note = '', ended = false;
    const session = await project.live({ cols, rows, display, reducedMotion, signal,
        async onFrame(next) {
            // Wait with the worker's drain withheld. Imperative flushes can exceed
            // the motion budget. While busy the session keeps only its latest draw.
            const remaining = readyAt - performance.now();
            if (remaining > 0)
                await wait(Math.ceil(remaining), undefined, { signal });
            if (signal.aborted)
                return;
            const current = prepareFrame(simulateFrame(next.frame, device));
            changed = 0;
            for (let i = 0; i < cols * rows; i++)
                if (!frame || frame.ch[i] !== current.ch[i] || frame.fg[i] !== current.fg[i] ||
                    frame.bg[i] !== current.bg[i] || frame.at[i] !== current.at[i])
                    changed++;
            report = next;
            frame = current;
            count++;
            readyAt = performance.now() + 1000 / display.maxFPS;
            view?.invalidate();
        } });
    session.finished.then(({ error }) => {
        ended = true;
        note = error ? 'App failed. Esc to return.' : 'App exited. R restarts.';
        view?.invalidate();
    });
    const switchBy = delta => view.exit((index + delta + deviceProfiles.length) % deviceProfiles.length);
    function send(control) {
        if (ended)
            return;
        const key = device.controls.includes(control) && deviceKey(control);
        note = !key ? 'No ' + control + ' control on ' + label : session.key(key) ? 'Sent ' + control : 'Input unavailable';
        view.focus('screen');
    }
    function input(e) {
        const k = e.key.ch?.toLowerCase() ?? e.key.name;
        if (k === 'enter' && e.target !== 'screen')
            return; // normal button activation
        e.preventDefault();
        if (k === 'escape' || k === 'q' || studioKey(e.key))
            return view.exit();
        if (k === 'd' || k === ']' || k === '[' || k === 'r')
            return switchBy(k === '[' ? -1 : k === 'r' ? 0 : 1);
        if (/^[1-9]$/.test(k) && Number(k) <= deviceProfiles.length)
            return view.exit(Number(k) - 1);
        if (Object.hasOwn(controls, k))
            return send(controls[k]);
        if (['h', 'j', 'k', 'l'].includes(k))
            pan(k);
    }
    function pan(k) {
        view.focus('screen');
        if (k === 'h' || k === 'l')
            panX = Math.max(0, Math.min(cols, panX + (k === 'h' ? -4 : 4)));
        if (k === 'j' || k === 'k')
            panY = Math.max(0, Math.min(rows, panY + (k === 'k' ? -2 : 2)));
    }
    function pointer(e) {
        if (ended)
            return;
        const token = report.frame.pointerRevision;
        const ok = e.action === 'click' ? session.click(e.col, e.row, token, e) : session.wheel(e.col, e.row, e.deltaRows, token, e);
        note = ok ? '' : 'No pointer target';
    }
    try {
        return await runView(ui, ctx => {
            view = ctx;
            const { cols: w, rows: h } = ctx;
            if (w < 40 || h < 12)
                return _jsx(Text, { children: "Resize to 40x12 or Esc" });
            if (!ctx.drag)
                session.cancelDrag?.();
            const side = h >= 19 && w >= cols + 28 ? 26 : 0;
            const wide = w >= stripWidth, numbered = w >= stripWidth + 2 * deviceProfiles.length;
            const room = w - side, depth = h - (side ? 3 : 5);
            const clipped = room < cols || depth < rows;
            const directions = [
                ...(room < cols ? [['h', '<', 'left'], ['l', '>', 'right']] : []),
                ...(depth < rows ? [['k', '^', 'up'], ['j', 'v', 'down']] : []),
            ];
            const border = room >= cols + 2 && depth >= rows + 2;
            panX = Math.max(0, Math.min(panX, cols - room));
            panY = Math.max(0, Math.min(panY, rows - depth));
            const x = align(room, cols, panX), y = align(depth, rows, panY);
            const describe = () => report.semantics.map(v => v.masked ? 'Protected field' : v.label).join(' / ').slice(0, 512) || label + ' preview';
            const metrics = width + 'x' + height + '  ' + cols + 'x' + rows + '  ' + palette(device) + '  ' + display.maxFPS + ' fps';
            const groups = buttons.map(row => row.filter(([name]) => device.controls.includes(name))).filter(row => row.length);
            function makeButton([name, text]) {
                const caption = w < 54 && !side ? short[name] ?? text : text;
                return _jsx(Button, { id: 'device-' + name, accessibleLabel: text, minW: caption.length + 4, grow: 1, h: 1, onActivate: () => send(name), children: caption }, name);
            }
            return _jsxs(Layer, { w: w, h: h, onKeyCapture: input, children: [_jsxs(Row, { h: 1, bg: button.bg, children: [_jsx(Text, { w: 9, fg: base.bg, bg: title.fg, align: "center", children: "DEVICES" }), _jsx(Text, { grow: 1, overflow: "ellipsis", fg: selected.fg, children: ' ' + label + (w >= 58 ? '  /  ' + project.name.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, '?') : '') }), !wide && _jsx(Button, { id: "prev-device", accessibleLabel: "Previous panel", w: 5, onActivate: () => switchBy(-1), children: '<' }), !wide && _jsx(Button, { id: "next-device", accessibleLabel: "Next panel", w: 5, onActivate: () => switchBy(1), children: '>' }), _jsx(Button, { id: "close-device", w: 8, onActivate: () => ctx.exit(), children: "Exit" })] }), wide ? _jsx(Row, { y: 1, h: 1, gap: 1, children: deviceProfiles.map((p, i) => _jsx(Button, { id: 'profile-' + p.id, minW: p.label.length + (numbered ? 6 : 4), grow: 1, fg: i === index ? base.bg : base.fg, bg: i === index ? selected.fg : button.bg, onActivate: () => ctx.exit(i), children: numbered ? (i + 1) + ' ' + p.label : p.label }, p.id)) }) : _jsx(Text, { y: 1, w: w, align: "center", fg: box.fg, children: metrics }), _jsxs(Layer, { y: 2, w: room, h: depth, children: [border && _jsx(Panel, { x: x - 1, y: y - 1, w: cols + 2, h: rows + 2, kind: "single" }), _jsx(Surface, { id: "screen", x: x, y: y, w: cols, h: rows, frame: frame, describe: describe, autoFocus: true, focusable: true, focusStyle: base, pointerEvents: "auto", onPointer: display.pointer ? pointer : undefined, onDrag: display.drag && report.frame.pointerDrag ? e => { session.drag(e, report.frame.pointerRevision); } : undefined })] }), side > 0 ? _jsxs(Panel, { x: room, y: 2, w: side, h: depth, title: " Display ", kind: "single", children: [_jsx(Text, { x: 1, fg: title.fg, children: width + 'x' + height + ' px  /  ' + cols + 'x' + rows }), _jsx(Text, { x: 1, y: 1, children: palette(device) + '  ' + display.maxFPS + ' fps max' }), _jsx(Text, { x: 1, y: 2, children: 'Grid ~' + (cols * rows * bytesPerCell) + ' B' }), _jsx(Text, { x: 1, y: 3, fg: box.fg, children: reducedMotion ? 'Reduced motion' : 'Full motion' }), _jsx(Text, { x: 1, y: 4, fg: box.fg, children: '#' + count + '  ' + changed + ' changed' }), _jsx(Text, { x: 1, y: 6, fg: selected.fg, children: 'Controls' + (display.pointer ? ' + pointer' : '') }), groups.map((row, i) => _jsx(Row, { x: 1, y: 7 + i, w: side - 4, h: 1, gap: 1, children: row.map(makeButton) }, i)), _jsx(Button, { id: "reset-device", x: 1, y: depth - 4, w: side - 4, onActivate: () => switchBy(0), children: "R  Restart" })] }) : _jsx(Layer, { y: h - 3, w: w, h: 2, children: [buttons.slice(0, 3), buttons.slice(3)].map((rows, i) => _jsxs(Row, { y: i, w: w, h: 1, gap: 1, children: [rows.flat().filter(([name]) => device.controls.includes(name)).map(makeButton), i === 1 && _jsx(Button, { id: "reset-device", minW: 9, grow: 1, onActivate: () => switchBy(0), children: "Reset" })] }, i)) }), _jsxs(Row, { y: h - 1, h: 1, w: w, children: [_jsx(Status, { grow: 1, fg: ended ? selected.fg : status.fg, overflow: "clip", children: ' ' + (note || '[] Panel') + (clipped ? '  HJKL pan' : '  Enter select') + '  Esc exit' +
                                    (side ? '  Bksp back' + (device.controls.includes('cw') ? '  Tab next  +/- dial' : '') : wide ? '  ' + metrics : '') }), directions.map(([key, text, name]) => _jsx(Button, { id: 'pan-' + name, w: 5, accessibleLabel: 'Pan ' + name, onActivate: () => pan(key), children: text }, key))] })] });
        }, { theme, pointer: true, onKey({ key }, ctx) {
                if (key.name === 'escape' || key.ch === 'q' || studioKey(key))
                    ctx.exit();
            } });
    }
    finally {
        view = undefined;
        stop.abort();
        await session.close();
    }
}
