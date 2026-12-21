// Generated from atlas-jsx/pilot.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
import { draw } from '@lowtolerance/taf/ui/draw';
import { atlas as runAtlas } from '../signal-atlas.js';
// Center each label against the whole screen, as Screen.center does even
// when an odd screen width puts the receiver half a cell off center.
function Receiver({ band: [rate, title, note], saved, x, y, w }) {
    return _jsxs(_Fragment, { children: [_jsx("box", { x: x, y: y, w: w, h: 10, fg: 14, kind: "double", title: " RECEIVER " }), _jsxs("text", { y: y + 2, align: "center", fg: 11, children: [rate, "  /  ", title] }), _jsx("text", { y: y + 4, align: "center", fg: 15, children: note }), _jsxs("text", { y: y + 6, align: "center", fg: 14, children: ["[Enter] ", saved ? 'Forget' : 'Save', " signal"] }), _jsx("text", { y: y + 8, align: "center", fg: 8, children: "[Esc] Back" })] });
}
function paintReceiver(screen, band, saved, x, y, w) {
    draw(screen, _jsx(Receiver, { band: band, saved: saved, x: x, y: y, w: w }));
}
export function atlas(ui) {
    return runAtlas(ui, paintReceiver);
}
