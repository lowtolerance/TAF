// Generated from light-table/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Bitmap, Button, Layer, Panel, Row, Status, Surface, Text, Timeline, createSurface, drawing, runView, subcells, themes, useMemo, } from '@lowtolerance/taf';
import { blockPair, interfaceTheme, presentationTier } from '@lowtolerance/taf/ui/progressive';
import { hex, lerpColor } from '@lowtolerance/taf/term/screen';
// One elevation per kilometre. The chart and the marker use the same stations.
const metres = [420, 930, 720, 1300, 1040, 1680, 1460, 2080, 1360, 1540, 840, 1090, 520];
const dawn = ['6a46bc', 'aa3e91', 'f97675', 'ffbe77', 'fff9c4', '8a356d', '392657', '181933', 'fff392'].map(hex);
const night = ['070e32', '142157', '2856a3', '327696', 'd5fffa', '456cab', '152e52', '060c21', '59eddf'].map(hex);
// Four sky bands, disk, distant ridge, foreground slope, ground and trail.
// The second ramp supplies the halo in the terminal's own inks.
const classic = [
    [[4, 5, 13, 9, 15, 1, 5, 0, 11], [5, 13, 9, 11]],
    [[0, 4, 12, 6, 15, 8, 0, 4, 14], [4, 12, 6, 14]],
];
const indexed = [
    [[98, 125, 210, 215, 230, 89, 54, 234, 228], [134, 169, 216, 222]],
    [[17, 18, 25, 31, 195, 61, 24, 233, 87], [24, 25, 32, 74]],
];
function terrain(w, h, scale = 1) {
    const sky = subcells(w, h), height = sky.height;
    const stations = metres.map((m, i) => ({
        x: Math.round(i * (w - 1) / 12), y: Math.round(height * (0.94 - 0.65 * m / 2080)),
    }));
    const cx = Math.round(w * 0.20), cy = Math.round(height * 0.28);
    const radius = Math.round(height * 0.115);
    sky.fill(0, 0, w, height, (_, y) => Math.min(3, Math.floor(6 * y / height)));
    for (let y = -radius; y <= radius; y++) {
        const half = Math.round(Math.sqrt(radius * radius - y * y));
        sky.line(cx - half, cy + y, cx + half, cy + y, 4);
    }
    // Fill the near ridge, then follow its upper edge with a fine trail.
    for (let x = 0; x < w; x++) {
        const far = Math.round(height * (0.54 + 0.09 * Math.sin(19 * x / w) + 0.055 * Math.sin(41 * x / w)));
        sky.line(x, far, x, height - 1, 5);
    }
    for (let i = 1; i < stations.length; i++) {
        const a = stations[i - 1], b = stations[i];
        for (let x = a.x; x <= b.x; x++) {
            const top = a.y + Math.round((x - a.x) * (b.y - a.y) / (b.x - a.x));
            sky.line(x, top, x, height - 1, (_, y) => y < top + 3 * scale ? 6 : 7);
        }
        sky.line(a.x, a.y, b.x, b.y, 8);
    }
    const glow = createSurface(w, h), mask = new Uint8Array(w * h);
    const light = drawing(glow, { bg: 4 });
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const t = 1 - Math.hypot(x - cx, 2 * y + 0.5 - cy) / (radius * 3);
            if (t <= 0)
                continue;
            mask[y * w + x] = Math.round(255 * t);
            light.plot(x, y, 4);
        }
    return { ridge: sky.frame, glow, mask, stations };
}
function profile(w, h) {
    const { ridge, glow, mask, stations } = terrain(w, h);
    // One second per kilometre. Set the marker's base position at the summit
    // so the same view is meaningful in a static or reduced-motion capture.
    const marker = createSurface(1, 1);
    marker.set(0, 0, '■', 15, 0);
    const stops = stations.map(({ x, y }) => ({ x, y: Math.floor(y / 2) - 1 }));
    const summit = stops[7];
    const tracks = ['x', 'y'].map(property => ({
        target: 'hiker', property, durationMs: 12000,
        keyframes: stops.map((p, i) => ({ atMs: i * 1000, value: p[property] - summit[property] })),
    }));
    return { ridge, glow, mask, marker, summit, spec: { id: 'walk', loop: true, tracks } };
}
// The diagram stores role IDs. Resolve both halves together before choosing a
// block, keeping the bright trail visible even when both inks are bright.
function role({ ch, fg, bg }, i, lower) {
    return ch[i] === '█' || ch[i] === (lower ? '▄' : '▀') ? fg[i] : bg[i];
}
function native(scene, palette, halo, ansi) {
    const { ridge, mask } = scene, { cols, rows } = ridge;
    const frame = createSurface(cols, rows);
    for (let i = 0; i < cols * rows; i++) {
        const x = i % cols, y = Math.floor(i / cols);
        const ink = key => key < 4 && mask[i] > [28, 132, 188, 76][(x & 1) + 2 * (y & 1)] ? halo[key] : palette[key];
        const a = role(ridge, i, false), b = role(ridge, i, true);
        const bottom = ink(b);
        let top = ink(a);
        if (ansi) {
            if (b === 8 && a !== 8 && top >= 8)
                top &= 7;
            const { ch, fg, bg } = blockPair(top, bottom);
            frame.set(x, y, ch, fg, bg);
        }
        else
            frame.set(x, y, top === bottom ? '█' : '▀', top, bottom);
    }
    return frame;
}
function pixels(w, h, palette) {
    const width = w * 3, height = h * 6, pixels = new Uint16Array(width * height);
    const { ridge, mask } = terrain(width, h * 3, 3);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const i = (y >> 1) * width + x, key = role(ridge, i, y & 1);
            const raw = palette[key], v = key < 4 ? lerpColor(raw, palette[4], mask[i] * .48 / 255) : raw;
            pixels[y * width + x] = ((v >> 8) & 0xf800) | ((v >> 5) & 0x7e0) | ((v >> 3) & 31);
        }
    return { width, height, pixels };
}
function Panorama({ w, h, dark, walk, tier, text }) {
    const scene = useMemo(() => profile(w, h), [w, h]);
    const ramp = text === 'ansi16' ? classic : text === 'indexed256' ? indexed : undefined;
    const [palette, halo] = ramp ? ramp[Number(dark)] : [dark ? night : dawn];
    const image = tier === 'graphics', rgb = dark ? night : dawn;
    const frame = useMemo(() => {
        if (image)
            return pixels(w, h, rgb);
        return ramp ? native(scene, palette, halo, ramp === classic) : scene.ridge;
    }, [scene, palette, image]);
    const describe = () => `North Pass at ${dark ? 'night' : 'dawn'}. A 12 km trail climbs from 420 m to 2,080 m at km 7, then descends to 520 m.`;
    const marker = _jsx(Surface, { id: "hiker", zIndex: 2, ...scene.summit, w: 1, h: 1, frame: scene.marker, pointerEvents: "none", decorative: true });
    return _jsxs(Layer, { w: w, h: h, children: [walk ? _jsx(Timeline, { spec: scene.spec, revision: w + 'x' + h, children: marker }) : marker, image ? _jsx(Bitmap, { w: w, h: h, frame: frame, describe: describe })
                : _jsx(Surface, { frame: frame, palette: ramp ? undefined : palette, describe: describe }), !ramp && !image && _jsx(Surface, { zIndex: 1, frame: scene.glow, palette: palette, blend: "screen", mask: scene.mask, opacity: 0.48, pointerEvents: "none", decorative: true }), _jsxs(Layer, { zIndex: 3, y: h - 1, h: 1, fg: 7, bg: palette[7], decorative: true, children: [_jsx(Text, { x: 1, w: 4, decorative: true, children: "0 km" }), _jsx(Text, { center: true, w: 4, decorative: true, children: "6 km" }), _jsx(Text, { x: w - 6, w: 5, decorative: true, children: "12 km" })] })] });
}
export default function lightTable(ui) {
    let dark = false, walk = true;
    function act({ motion, exit }, key) {
        if (key === 'q' || key === 'escape')
            return exit();
        if (key === 'n')
            dark = !dark;
        if (key === 'm' && motion.mode === 'full')
            walk = !walk;
    }
    return runView(ui, ctx => {
        if (ctx.cols < 40 || ctx.rows < 14)
            return _jsx(Text, { overflow: "clip", children: "Resize to 40x14 or Q to quit" });
        const w = Math.min(110, ctx.cols - 2), h = Math.min(28, ctx.rows - 4);
        const caps = ui.capabilities;
        const tier = presentationTier(caps, caps.graphicsMode === 'web' ? 'web' : 'text');
        const moving = ctx.motion.mode === 'full';
        return _jsxs(Panel, { theme: interfaceTheme(caps), center: true, kind: "single", title: "LIGHT TABLE / North Pass", w: w + 2, h: h + 4, children: [_jsx(Panorama, { tier: tier, text: presentationTier(caps), w: w, h: h, dark: dark, walk: moving && walk }), _jsxs(Status, { y: h, h: 1, align: "center", fg: 15, bg: 4, children: [dark ? 'Night' : 'Dawn', "   /   Summit 2,080 m at km 7"] }), _jsxs(Row, { y: h + 1, h: 1, gap: 1, justify: "center", children: [_jsx(Button, { id: "light", autoFocus: true, w: 11, onActivate: () => act(ctx, 'n'), children: dark ? 'N Dawn' : 'N Night' }), moving && _jsx(Button, { id: "motion", w: 11, onActivate: () => act(ctx, 'm'), children: walk ? 'M Still' : 'M Walk' }), _jsx(Button, { id: "leave", onActivate: () => act(ctx, 'q'), children: "Q Quit" })] })] });
    }, {
        pointer: true, theme: themes.ocean, motion: { fps: 8 },
        onKey({ key }, ctx) { act(ctx, key.ch?.toLowerCase() ?? key.name); },
    });
}
