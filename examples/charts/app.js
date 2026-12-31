// Generated from charts/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Bitmap, Chart, Sparkline, Meter, Waveform, Column, Row, Text, Surface, createSurface, interfaceTier, runView } from '@lowtolerance/taf';
import { hex } from '@lowtolerance/taf/term/screen';
const values = [21, 39, 30, 52, 66, 42, 80, 49];
const samples = Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i / 29) * Math.sin(i / 300));
const [min, max, last] = [Math.min(...samples), Math.max(...samples), samples.at(-1)].map(n => Number(n.toPrecision(3)));
const describe = () => 'Waveform min ' + min + ', max ' + max + ', last ' + last;
const modes = ['line', 'column', 'bar'];
// Plot, trace, load, scope paper and key strip.
const colors = [
    [11, 14, 10, 0, 4],
    [221, 87, 119, 233, 17],
    ['ffc761', '59e3db', '99e699', '071621', '142951'].map(hex),
    ['ffdc7d', '87fff4', 'b7ff97', '041820', '172f53'].map(hex),
];
// Fit the scope to its allotted pane. Keep the same extrema as the cell
// waveform and connect neighboring samples when magnifying the trace.
function scope({ cols, rows }) {
    if (!cols || !rows)
        return null;
    const scale = Math.min(6, Math.floor(Math.sqrt(262144 / (cols * rows))));
    const width = cols * scale, height = rows * scale * 2;
    const pixels = new Uint16Array(width * height);
    const y = v => Math.round((1 - v) * (height - 1) / 2);
    let last = y(samples[0]);
    for (let x = 0; x < width; x++) {
        const start = Math.floor(x * samples.length / width), end = Math.floor((x + 1) * samples.length / width);
        let low = last, high = last;
        for (let i = start; i < Math.max(start + 1, end); i++) {
            last = y(samples[i]);
            low = Math.min(low, last);
            high = Math.max(high, last);
        }
        for (let j = 0; j < height; j++) {
            const d = Math.max(low - j, j - high);
            const rule = j === height / 2 || (x % (scale * 5) === 0 && j % scale === 0);
            pixels[j * width + x] = d <= 0 ? 0x97ff : d === 1 ? 0x1574 : rule ? 0x11c8 : 0x08a4;
        }
    }
    return _jsx(Bitmap, { w: cols, h: rows, frame: { width, height, pixels }, describe: describe });
}
// At 20 columns the normal numbered axis would displace a sample. Give
// each reading two cells and put its exact percentage above the column.
function compactColumns(title, plot, paper) {
    const frame = createSurface(20, 6);
    frame.fill(0, 0, 20, 6, ' ', { fg: plot, bg: paper });
    frame.put(0, 0, 'Load % / column', { fg: 15, bg: paper });
    values.forEach((value, i) => {
        const x = i * 2 + 2, halves = Math.round(value * 8 / 100);
        frame.put(x, 1, String(value), { fg: i % 2 ? 15 : plot, bg: paper });
        for (let j = 0; j < halves; j += 2)
            frame.set(x, 5 - j / 2, j + 1 === halves ? '▄' : '█', plot, paper);
    });
    return _jsx(Surface, { frame: frame, w: 20, h: 6, describe: () => title + '. Series 1 min ' +
            Math.min(...values) + ', max ' + Math.max(...values) + ', last ' + values.at(-1) });
}
export default function charts(ui) {
    let mode = 0;
    return runView(ui, ({ cols, rows }) => {
        if (cols < 20 || rows < 8)
            return _jsx(Text, { children: "Resize or Q to exit" });
        const caps = ui.capabilities;
        const [plot, trace, load, paper, strip] = colors[interfaceTier(caps)];
        const title = 'Sample load (%) / ' + modes[mode];
        const help = 'Space chart   Q exit';
        return _jsxs(Column, { w: cols, h: rows, children: [cols === 20 && modes[mode] === 'column' ? compactColumns(title, plot, paper) :
                    _jsx(Chart, { title: cols < title.length ? 'Load % / ' + modes[mode] : title, accessibleLabel: title, series: [{ values, color: plot }], type: modes[mode], bg: paper, w: cols, grow: 2, minH: 6 }), rows >= 9 && _jsxs(Row, { h: 1, children: [_jsx(Text, { w: 10, fg: plot, children: "Trend" }), _jsx(Sparkline, { fg: plot, values: values, grow: 1 })] }), _jsxs(Row, { h: 1, children: [_jsx(Text, { w: 10, fg: load, children: "Load 49%" }), _jsx(Meter, { fg: load, value: 49, max: 100, warning: 75, grow: 1 })] }), rows >= 11 && (caps.graphicsMode === 'web'
                    ? _jsx("container", { w: cols, minH: 2, grow: 1, children: scope })
                    : _jsx(Waveform, { samples: samples, fg: trace, bg: paper, w: cols, minH: 2, grow: 1 })), _jsx(Text, { h: 1, w: cols, fg: 15, bg: strip, accessibleLabel: help, children: help.padEnd(cols) })] });
    }, { onKey({ key }, ctx) {
            if (key.ch === ' ')
                mode = (mode + 1) % modes.length;
            if (key.name === 'escape' || key.ch?.toLowerCase() === 'q')
                ctx.exit();
        } });
}
