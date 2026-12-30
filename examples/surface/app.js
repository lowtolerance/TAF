// Generated from surface/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { runView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { CellGrid } from '../components/cell-grid.js';
const map = [
    '...^^^..~~...^^^^',
    '..C####..~~...^^.',
    '...^^.#.~~.......',
    '......##X####....',
    '..^....~~...#..~~',
    '.^^....~~...##D~~',
    '^^^...~~......~~~',
];
const terrain = {
    '.': { name: 'Meadow', fg: 8 },
    '^': { name: 'Pines', fg: 10 },
    '~': { name: 'Water', fg: 12 },
    '#': { name: 'Trail', fg: 7 },
    C: { name: 'Pine Camp', fg: 11 },
    X: { name: 'Mill Bridge', fg: 11 },
    D: { name: 'East Dock', fg: 11 },
};
// Look up the terrain on the original map, even when the cursor covers it.
export default function survey(ui) {
    const frame = new Screen(map[0].length, map.length);
    let x = 0, y = 0, selected = 'Pick a cell';
    const location = () => `(${x},${y})  ${terrain[map[y][x]].name}`;
    const move = (col, row) => { x = col; y = row; };
    function pick(col, row) {
        move(col, row);
        selected = `Selected ${location()}`;
    }
    return runView(ui, () => {
        map.forEach((line, row) => frame.put(0, row, line, { fg: col => terrain[line[col]].fg }));
        frame.put(x, y, '@', { fg: 14 });
        return _jsxs("box", { center: true, w: 34, h: 13, title: "Survey", children: [_jsx(CellGrid, { id: "map", x: 7, y: 1, frame: frame, col: x, row: y, onMove: move, onActivate: pick, describe: () => `Map 17 by 7. Pine Camp at 2,1. Mill Bridge at 8,3. East Dock at 14,5. Cursor ${location()}. ${selected}` }), _jsxs("text", { x: 1, y: 8, fg: 14, children: ["Cursor   ", location()] }), _jsx("text", { x: 1, y: 9, fg: 11, children: selected }), _jsx("text", { x: 1, y: 10, children: "Arrows + Enter / Click / Esc" })] });
    }, { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); } });
}
