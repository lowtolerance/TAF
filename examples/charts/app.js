// Generated from charts/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Chart, Sparkline, Meter, Waveform, Column, Row, Text, runView } from '@lowtolerance/taf';
const values = [21, 39, 30, 52, 66, 42, 80, 49];
const samples = Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i / 29) * Math.sin(i / 300));
const modes = ['line', 'column', 'bar'];
export default function charts(ui) {
    let mode = 0;
    return runView(ui, ({ cols, rows }) => {
        if (cols < 24 || rows < 11)
            return _jsx(Text, { children: "Resize or Q to exit" });
        return _jsxs(Column, { w: cols, h: rows, children: [_jsx(Chart, { title: 'Sample load (%) / ' + modes[mode], data: values, type: modes[mode], w: cols, grow: 2, minH: 6 }), _jsxs(Row, { h: 1, children: [_jsx(Text, { w: 10, children: "Trend" }), _jsx(Sparkline, { values: values, grow: 1 })] }), _jsxs(Row, { h: 1, children: [_jsx(Text, { w: 10, children: "Load 49%" }), _jsx(Meter, { value: 49, max: 100, warning: 75, grow: 1 })] }), _jsx(Waveform, { samples: samples, fg: 14, w: cols, minH: 2, grow: 1 }), _jsx(Text, { h: 1, fg: 7, children: "Space chart   Q exit" })] });
    }, { onKey({ key }, ctx) {
            if (key.ch === ' ')
                mode = (mode + 1) % modes.length;
            if (key.name === 'escape' || key.ch?.toLowerCase() === 'q')
                ctx.exit();
        } });
}
