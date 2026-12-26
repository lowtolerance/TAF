// Generated from surface/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { runView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
// A single focusable control for the entire map. Coordinates start at (0,0).
export default function survey(ui) {
    const frame = new Screen(17, 7);
    let x = 0, y = 0, selected = 'Pick a cell';
    const pick = () => { selected = `Selected (${x},${y})`; };
    function point(event) {
        if (event.action !== 'click')
            return false;
        x = event.col;
        y = event.row;
        pick();
    }
    function navigate(event) {
        switch (event.key.name) {
            case 'left':
                x = Math.max(0, x - 1);
                break;
            case 'right':
                x = Math.min(frame.cols - 1, x + 1);
                break;
            case 'up':
                y = Math.max(0, y - 1);
                break;
            case 'down':
                y = Math.min(frame.rows - 1, y + 1);
                break;
            case 'enter':
                pick();
                break;
            default: return;
        }
        event.preventDefault();
    }
    return runView(ui, () => {
        for (let row = 0; row < frame.rows; row++)
            frame.put(0, row, '.'.repeat(frame.cols), { fg: 8 });
        frame.put(8, 3, 'X', { fg: 11 });
        frame.put(x, y, '@', { fg: 14 });
        return _jsxs("box", { center: true, w: 34, h: 13, title: "Survey", children: [_jsx("surface", { id: "map", x: 7, y: 1, frame: frame, focusable: true, onPointer: point, onKey: navigate, describe: () => `Map 17 by 7. Landmark at 8,3. Cursor at ${x},${y}. ${selected}` }), _jsx("text", { x: 7, y: 9, children: selected }), _jsx("text", { x: 1, y: 10, children: "Arrows + Enter / Click / Esc" })] });
    }, { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); } });
}
