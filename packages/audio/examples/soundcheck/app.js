// Generated from ../packages/audio/examples/soundcheck/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
import { AudioProvider, AudioControls, AudioCue, TrackerPosition, useAudio, useCue, useState, useRef, useEffect, runView, themes, } from '@lowtolerance/taf';
export { sounds } from './probe.js';
// The view clock works even without the optional engine. Its only job is
// to display the known timing of this test pattern on a silent terminal.
function useTransport() {
    const [state, setState] = useState('stopped');
    const time = useRef({ base: 0, start: 0 });
    function elapsed() {
        return time.current.base + (state === 'playing' ? performance.now() - time.current.start : 0);
    }
    function change(next) {
        time.current = { base: next === 'stopped' ? 0 : elapsed(), start: performance.now() };
        setState(next);
    }
    return { state, change, row: Math.floor(elapsed() / 120) % 64 };
}
export function Soundcheck({ exit, cols, rows, plain }) {
    const audio = useAudio();
    const { state, change, row } = useTransport();
    const cue = useCue('probe', { state, channel: 'music' });
    const [count, setCount] = useState(0);
    const [level, setLevel] = useState(100);
    const [muted, setMuted] = useState(false);
    const position = cue?.position ?? { order: 0, pattern: 0, row };
    const current = position.row;
    const output = muted ? 'Muted' : audio.supports('music') ? 'Sound on' : 'Silent';
    const active = state === 'playing' && current % 4 < 2 ? Math.floor(current / 4) % 4 : -1;
    const [, redraw] = useState(0);
    useEffect(() => {
        if (plain)
            return;
        let supported = audio.supports('music');
        const timer = setInterval(() => {
            const next = audio.supports('music');
            if (state === 'playing' || next !== supported)
                redraw(n => n + 1);
            supported = next;
        }, state === 'playing' ? 100 : 500);
        return () => clearInterval(timer);
    }, [state, plain, audio]);
    function volume(delta) {
        const next = Math.min(100, Math.max(0, level + delta));
        audio.setLevel('music', next / 100);
        setLevel(next);
    }
    function mute() {
        audio.mute(!muted);
        setMuted(!muted);
    }
    function test() { setCount(n => n + 1); }
    function shortcuts(event) {
        const { key } = event;
        if (event.defaultPrevented || key.ctrl || key.alt || key.name !== 'char')
            return;
        switch (key.ch.toLowerCase()) {
            case 'p':
                change(state === 'playing' ? 'paused' : 'playing');
                break;
            case 's':
                change('stopped');
                break;
            case 't':
                test();
                break;
            case 'm':
                mute();
                break;
            case '-':
                volume(-10);
                break;
            case '+':
                volume(10);
                break;
            case 'q':
                exit();
                break;
            default: return;
        }
        event.preventDefault();
    }
    const Frame = plain ? 'column' : 'box';
    const display = cols < 40 || rows < 14
        ? _jsx("status", { onKey: shortcuts, children: "Resize to 40x14 or Esc" })
        : _jsx(Frame, { ...(plain ? {} : { title: 'TAF  /  SOUNDCHECK', kind: 'double', fg: 11, center: true }), w: Math.min(52, cols), h: 14, onKey: shortcuts, language: "en", children: _jsxs("column", { h: 12, children: [_jsx("text", { fg: 15, children: "Channel test   MOD / 4 channels" }), _jsx(TrackerPosition, { position: position, fg: 14 }), _jsx("text", { decorative: true, fg: 8, children: '     ' + Array.from({ length: 16 }, (_, i) => i === current % 16 ? 'v ' : '  ').join('') }), [0, 1, 2, 3].map(ch => _jsx("text", { decorative: true, fg: active === ch ? 14 : 7, children: 'CH' + (ch + 1) + '  ' + Array.from({ length: 16 }, (_, i) => i === ch * 4 ? '# ' : '. ').join('') }, ch)), _jsx(AudioControls, { id: "transport", state: state, onChange: change, autoFocus: true }), _jsxs("row", { gap: 1, h: 1, children: [_jsx("button", { id: "down", accessibleLabel: "Lower music volume", onActivate: () => volume(-10), children: "-" }), _jsx("button", { id: "up", accessibleLabel: "Raise music volume", onActivate: () => volume(10), children: "+" }), _jsx("button", { id: "mute", onActivate: mute, children: muted ? 'Unmute' : 'Mute' }), _jsx("button", { id: "effect", onActivate: test, children: "Test" })] }), _jsx("status", { children: state + ' / ' + output + ' / ' + level + '% / Test ' + count }), _jsx("text", { children: "P Play/Pause   S Stop   M Mute" }), _jsx("text", { children: "T Test   +/- Music   Esc Exit" })] }) });
    // Keep the effect at a stable location so resizing cannot replay it.
    return _jsxs(_Fragment, { children: [count > 0 && _jsx(AudioCue, { asset: "test", channel: "effects", revision: count }), display] });
}
export default function soundcheck(ui) {
    return runView(ui, ({ exit }) => _jsx(AudioProvider, { value: ui.services.audio, children: _jsx(Soundcheck, { cols: ui.cols, rows: ui.rows, plain: ui.services.plain, exit: exit }) }), { pointer: true, theme: themes.contrast, onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); } });
}
