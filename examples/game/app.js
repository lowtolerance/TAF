// Generated from game/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Layer, Text, GameViewport, GameHUD, DialogueBox, Cutscene, createTilemap, decodeFrames, runView } from '@lowtolerance/taf';
export const gamepad = { left: 'left', right: 'right', up: 'up', down: 'down', south: 'enter', east: 'escape', west: 'r' };
export const touchKeys = [
    { key: 'left', label: 'Left' }, { key: 'up', label: 'Up' }, { key: 'down', label: 'Down' }, { key: 'right', label: 'Right' },
    { key: 'enter', label: 'Launch' }, { key: 'r', label: 'Replay' }, { key: 'escape', label: 'Quit' },
];
const art = (cols, fg, ...lines) => decodeFrames({ version: 1, kind: 'sprite', cols, rows: 1,
    frames: lines.map(data => ({ data, fg, durationMs: 300 })) });
const launch = art(22, 14, '[>             ] READY', '[====>         ] POWER', '[=========>    ] POWER', '[==============] GO');
const [floor, star, ship, goal] = ['.', '+', '>', '*'].map((s, i) => art(1, [8, 6, 11, 14][i], s).frames[0]);
export default async function game(ui) {
    const map = createTilemap({ cols: 128, rows: 32, width: 1, height: 1, tiles: [floor, star],
        cells: Array.from({ length: 4096 }, (_, i) => Number(i % 17 === 0)) });
    let x = 2, y = 2, moves = 0, intro = true, revision = 0;
    const won = () => x === 10 && y === 2;
    function move(dx, dy) {
        if (won())
            return;
        x = Math.max(0, Math.min(127, x + dx));
        y = Math.max(0, Math.min(31, y + dy));
        moves++;
    }
    return runView(ui, ({ cols: w, rows: h }) => {
        if (w < 24 || h < 9)
            return _jsx(Text, { children: "Resize or Q to quit" });
        return _jsxs(Layer, { w: w, h: h, children: [_jsx(GameHUD, { w: w, stats: [{ name: 'Moves', value: moves }, { name: 'Range', value: Math.abs(x - 10) + Math.abs(y - 2), max: 146 }] }), intro ? _jsx(Cutscene, { revision: revision, id: "launch", y: 3, sequence: launch, accessibleLabel: "Ready for launch" }) :
                    _jsx(GameViewport, { id: "field", y: 2, w: w, h: h - 6, map: map, camera: { x: Math.max(0, x - Math.floor(w / 2)), y: Math.max(0, y - Math.floor((h - 6) / 2)) }, sprites: [{ id: 'target', x: 10, y: 2, frame: goal }, { id: 'ship', x, y, frame: ship }], accessibleLabel: 'Ship at ' + x + ', ' + y + '. Target at 10, 2.', onPick: hit => move(Math.sign(hit.x - x), Math.sign(hit.y - y)) }), _jsx(DialogueBox, { y: h - 4, w: w, h: 3, speaker: "Flight control", text: intro ? 'Enter to launch' : won() ? 'Docked! R to replay' : 'Move > to * with arrows, WASD or click.' }), _jsx(Text, { y: h - 1, fg: 11, children: "R replay  Q quit" })] });
    }, { pointer: true,
        actions: { left: ['left', 'a'], right: ['right', 'd'], up: ['up', 'w'], down: ['down', 's'] },
        onAction({ name, phase }) {
            if (intro || phase === 'release')
                return;
            const [dx, dy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[name];
            move(dx, dy);
        },
        onKey({ key }, ctx) {
            const ch = key.ch?.toLowerCase();
            if (ch === 'q' || key.name === 'escape')
                return ctx.exit();
            if (ch === 'r') {
                x = 2;
                y = 2;
                moves = 0;
                intro = true;
                revision++;
            }
            if (key.name === 'enter')
                intro = false;
        }
    });
}
