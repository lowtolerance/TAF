// Generated from harbor/app.jsx with npm run build:jsx.
import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { interfaceTheme, Animate, Bitmap, Sprite, Timeline, presentationTier, composeTimeline, createTimeline, decodeFrames, frameTrack, runView, themes, useMemo, } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { coast, reflections } from './coast.js';
const period = 12000;
const cues = [{ name: 'pass', asset: 'kick' }];
const change = [{ target: 'coast', transition: 'dissolve', durationMs: 800, seed: 31 }];
const still = [{ target: 'coast', transition: 'cut', durationMs: 0 }];
// Original ANSI tugboat. Smoke and wake change as the tug moves.
// Each two-second sheet is reused six times during the crossing.
const tug = decodeFrames({
    version: 1, kind: 'ansi', cols: 16, rows: 4,
    frames: [' °∙', '∙°', '  °', '  ∙°'].map((smoke, i) => ({
        durationMs: [450, 450, 600, 500][i],
        data: [
            '\x1b[37m' + smoke + ' '.repeat(4 - smoke.length) + '\x1b[91m▄\x1b[93m   ■',
            '    \x1b[97m█ ▄█▀█▄',
            '  \x1b[91m▄██\x1b[97m██\x1b[93;44m■\x1b[97m█\x1b[93m■\x1b[97m█\x1b[0;91m▄▄▄▀',
            '\x1b[96m' + (i % 2 ? '─∙ ' : '∙─ ') + '\x1b[31m▀████████▀',
        ].join('\n'),
    })),
});
const surf = decodeFrames({
    version: 1, kind: 'sprite', cols: 13, rows: 1,
    frames: [' ──   ∙', '    ──  ─', ' ∙    ─  ∙──', '  ─     ∙'].map(data => ({ durationMs: 500, fg: 14, data })),
});
function crossing(width) {
    const start = Math.floor(width / 7), dock = Math.round(width * 0.78) - 9;
    const repeat = { children: [frameTrack('tug', tug), frameTrack('surf', surf)] };
    return composeTimeline({
        id: 'crossing', loop: true, labels: { pass: 6000 }, markers: [{ name: 'pass', label: 'pass' }],
        children: [
            { staggerMs: tug.durationMs, children: Array(period / tug.durationMs).fill(repeat) },
            { target: 'tug', property: 'x', durationMs: period, keyframes: [
                    { atMs: 0, value: 0 }, { atMs: 6000, value: dock - start, easing: 'easeIn' },
                    { atMs: 9300, value: width - start, easing: 'hold' },
                    { atMs: 9400, value: -start - tug.cols }, { atMs: period, value: 0 },
                ] },
            { target: 'coast', property: 'frame', durationMs: period, easing: 'easeInOutSine',
                keyframes: [8, 0, 8, 0, 8].map((value, i) => ({ atMs: i * 3000, value })) },
            { target: 'rail', property: 'frame', durationMs: period, from: 0, to: width - 1 },
        ],
    });
}
// The pointer bar itself is a frame track. It stays in sync even if the
// terminal skips straight to the end of a loop after backpressure.
function playhead(width) {
    const rail = new Screen(width, 1);
    rail.fill(0, 0, width, 1, '─', { fg: 6, bg: 0 });
    for (let i = 1; i <= 3; i++)
        rail.set(Math.floor(width * i / 4), 0, '┼', 7, 0);
    return Array.from({ length: width }, (_, i) => {
        if (i)
            rail.set(i - 1, 0, '═', 14, 0);
        rail.set(i, 0, '■', 11, 0);
        return rail.snapshot();
    });
}
// Only immutable art and score data are shared. Two viewport sizes fit in
// the cache. Playheads, audio grants and rendered frames belong to each view.
const scenes = new Map();
function scenery(width, height, tier) {
    const key = width + 'x' + height;
    let set = scenes.get(key);
    if (!set) {
        set = { spec: crossing(width), rail: playhead(width), inks: new Map() };
        if (scenes.size === 2)
            scenes.delete(scenes.keys().next().value);
        scenes.set(key, set);
    }
    if (!set.inks.has(tier))
        set.inks.set(tier, {
            spec: set.spec, rail: set.rail,
            night: coast(width, height, false, tier), morning: coast(width, height, true, tier),
        });
    return set.inks.get(tier);
}
function Panorama({ width, height, dawn, lightRevision, scene: { night, morning }, outgoing, pixels }) {
    const frames = dawn ? morning : night;
    const shore = Math.round(height * 0.66) + 1;
    const water = useMemo(() => pixels ? reflections(width, height - shore, dawn) : null, [width, height, shore, dawn, pixels]);
    return _jsxs(_Fragment, { children: [_jsx(Animate, { id: "light", steps: lightRevision ? change : still, revision: lightRevision, children: _jsx("surface", { id: "coast", w: width, h: height, frame: frames[8], frames: frames, outgoingFrame: outgoing, continueTransition: true, describe: () => `A tug crosses the bay below a striped lighthouse at ${dawn ? 'sunrise' : 'night'}. The tug passes the point six seconds into the crossing.` }) }), water && _jsx(Bitmap, { id: "water", y: shore, w: width, h: height - shore, frame: water, decorative: true }), _jsx(Sprite, { id: "surf", x: Math.floor(width / 2), y: height - 1, w: surf.cols, h: 1, sequence: surf, transparentSpaces: true, autoplay: false, decorative: true }), _jsx(Sprite, { id: "tug", x: Math.floor(width / 7), y: Math.min(height - 4, shore - 3), w: tug.cols, h: 4, sequence: tug, transparentSpaces: true, autoplay: false, decorative: true })] });
}
function Harbor({ ui, ctx, width, height, audio, dawn, lightRevision, revision, act }) {
    const { motion } = ctx;
    const moving = motion.mode === 'full', wide = width >= 62;
    const caps = ui.capabilities, pointer = caps?.pointer, drag = caps?.drag;
    const tier = presentationTier(caps), pixels = caps?.graphicsMode === 'web' && tier !== 'ansi16';
    const scene = useMemo(() => scenery(width, height, tier), [width, height, tier]);
    const { spec, rail } = scene;
    const player = () => motion.get('crossing');
    const paused = player()?.status === 'paused';
    // Sample the outgoing sky at the actual lens angle, even while paused.
    // An interrupted dissolve hands its last composite to the next one.
    const outgoing = useMemo(() => {
        if (!moving || !lightRevision)
            return;
        const preview = createTimeline(spec, { now: () => 0 });
        const frame = preview.sample(player()?.positionMs ?? 0).find(item => item.target === 'coast');
        preview.cancel();
        return (dawn ? scene.night : scene.morning)[frame.value];
    }, [scene, moving, lightRevision, dawn]);
    function scrub({ col }) {
        if (!moving)
            return;
        const at = Math.max(0, Math.min(width - 1, col));
        player().pause();
        player().seek(Math.ceil(period * at / width));
    }
    const title = 'NIGHT HARBOR' + (wide ? '   /   Eastbound' : '') + (dawn ? '   +   Dawn' : '   +   Moonlight');
    return _jsxs("box", { theme: interfaceTheme(caps), center: true, fillInside: false, w: width + 2, h: height + 6, kind: "single", title: title, children: [_jsxs(Timeline, { spec: spec, revision: revision, audio: audio, cues: cues, children: [_jsx(Panorama, { width, height, dawn, lightRevision, scene, outgoing, pixels }), _jsx("surface", { id: "rail", y: height, w: width, h: 1, frame: rail[0], frames: rail, onPointer: event => event.action === 'click' ? scrub(event) : false, onDrag: drag ? event => { if (event.action === 'end')
                            scrub(event); } : undefined, describe: () => moving ? 'Twelve-second loop. ' + (drag ? 'Click or drag to seek. ' : pointer ? 'Click to seek. ' : '') + 'Left and right step a quarter second.' : 'Still view.' })] }), _jsxs("row", { y: height + 1, h: 1, justify: "center", gap: 1, children: [_jsx("button", { id: "play", w: 11, disabled: !moving, onActivate: () => act('p'), children: paused ? 'P Play' : 'P Pause' }), _jsx("button", { id: "replay", disabled: !moving, onActivate: () => act('r'), children: "R Replay" }), _jsx("button", { id: "palette", w: 11, onActivate: () => act('d'), children: dawn ? 'D Night' : 'D Dawn' }), wide && _jsxs("button", { id: "motion", w: 13, onActivate: () => act('m'), children: ["M ", motion.mode] }), wide && _jsx("button", { id: "quit", onActivate: () => act('q'), children: "Q Quit" })] }), wide ? _jsx("text", { y: height + 2, h: 1, align: "center", fg: 7, children: moving ? (drag ? 'Left / Right  Step     Drag  Seek     Tab / Enter  Select' : 'Left / Right  Step     Tab / Enter  Select') : 'Still view     D changes the sky     M changes motion' }) : _jsxs("row", { y: height + 2, h: 1, justify: "center", gap: 1, children: [_jsxs("button", { id: "motion", w: 13, onActivate: () => act('m'), children: ["M ", motion.mode] }), _jsx("button", { id: "quit", onActivate: () => act('q'), children: "Q Quit" })] }), _jsx("status", { y: height + 3, h: 1, align: "center", bg: 4, fg: 15, children: !moving ? 'Still view   /   ' + motion.mode : (paused ? 'Paused' : 'Sailing') +
                    (wide ? '    ∙    12 s loop    ∙    Beacon at 6 s' : '   /   Left + Right step') })] });
}
// A small still postcard keeps the sky control available while resizing.
function Postcard({ cols, rows, tier, dawn }) {
    const width = Math.min(80, cols), height = Math.min(18, rows - 2);
    const frame = useMemo(() => coast(width, height, dawn, tier)[8], [width, height, dawn, tier]);
    return _jsxs("column", { center: true, w: width, h: height + 2, children: [_jsx("surface", { w: width, h: height, frame: frame, describe: () => `Night Harbor. The striped lighthouse at ${dawn ? 'sunrise' : 'night'}.` }), _jsx("text", { h: 1, align: "center", fg: 14, children: "Resize to 40x14" }), _jsxs("text", { h: 1, align: "center", fg: 11, children: ["D ", dawn ? 'Night' : 'Dawn', "   Q Quit"] })] });
}
export default function harbor(ui, { now, mode = 'full', onFrame } = {}) {
    let cols = ui.cols, rows = ui.rows;
    let dawn = false, lightRevision = 0, revision = 0;
    function action({ exit, motion }, name) {
        if (name === 'q')
            return exit();
        if (name === 'd') {
            dawn = !dawn;
            lightRevision++;
        }
        if (name === 'm') {
            motion.setMode({ full: 'reduced', reduced: 'off', off: 'full' }[motion.mode]);
            revision++;
            lightRevision = 0;
            return;
        }
        const player = motion.get('crossing');
        if (motion.mode !== 'full' || !player)
            return;
        if (name === 'p')
            player.status === 'paused' ? player.resume() : player.pause();
        if (name === 'r') {
            player.resume();
            revision++;
        }
        if (name === 'left' || name === 'right') {
            player.pause();
            player.seek((player.positionMs + period + (name === 'left' ? -250 : 250)) % period);
        }
    }
    return runView(ui, ctx => {
        if (ctx.cols < 40 || ctx.rows < 14) {
            if (ctx.cols < 18 || ctx.rows < 8)
                return _jsx("text", { overflow: "clip", children: "Q quits. Resize to 40x14" });
            return _jsx(Postcard, { cols: ctx.cols, rows: ctx.rows, tier: presentationTier(ui.capabilities), dawn: dawn });
        }
        const width = Math.min(ctx.cols - 2, 116), height = Math.min(ctx.rows - 6, 30);
        return _jsx(Harbor, { ui, ctx, width, height, dawn, revision, lightRevision, audio: ui.services?.audio, act: name => action(ctx, name) });
    }, {
        now, onFrame, motion: { mode, fps: 10 }, pointer: true, theme: themes.ocean,
        onResize() {
            // Same-grid notifications can withdraw pixels. Keep the paused playhead.
            if (cols === ui.cols && rows === ui.rows)
                return;
            cols = ui.cols;
            rows = ui.rows;
            revision++;
            lightRevision = 0;
        },
        onKey({ key }, ctx) {
            action(ctx, key.name === 'escape' ? 'q' : key.ch?.toLowerCase() ?? key.name);
        },
    });
}
