// Generated from animation/app.jsx with npm run build:jsx.
import { jsxs as _jsxs, jsx as _jsx } from "@lowtolerance/taf/jsx-runtime";
import { interfaceTheme, Button, Column, Panel, Row, runView, themes, Timeline } from '@lowtolerance/taf';
const spec = {
    id: 'presence',
    tracks: [
        { target: 'friends', transition: 'wipe', durationMs: 240 },
        { target: 'online', property: 'x', from: -4, to: 0, atMs: 120, durationMs: 160, easing: 'easeOut' },
    ],
};
function Friend({ width, handle, present, activity, id }) {
    const wide = width >= 48;
    return _jsxs(Row, { h: 1, children: [_jsxs("text", { id: id, w: wide ? 14 : width - 12, fg: present ? 15 : 7, children: [present ? '  ■ ' : '  · ', handle] }), _jsx("text", { w: 10, fg: present ? 10 : 7, children: present ? 'Online' : 'Offline' }), wide && _jsx("text", { fg: 7, children: activity })] });
}
function FriendsPanel({ width, online, revision }) {
    return _jsx(Timeline, { spec: spec, revision: revision, children: _jsx(Panel, { id: "friends", title: "Friends", kind: "single", h: 7, children: _jsxs(Column, { y: 1, children: [_jsx(Friend, { width: width, id: "online", handle: "Finch", present: online, activity: online ? 'Reading messages' : 'Just signed off' }), _jsx(Friend, { width: width, handle: "Kestrel", present: true, activity: "DCC, floor 3" }), _jsx(Friend, { width: width, handle: "Static", present: false, activity: "Last seen yesterday" })] }) }) });
}
export default function friends(ui, { now } = {}) {
    let online = true, revision = 0;
    function toggle() {
        online = !online;
        revision++;
    }
    return runView(ui, ({ cols, rows, motion }) => {
        if (cols < 36 || rows < 12)
            return _jsx("text", { overflow: "clip", children: "Resize to 36x12 or Q to quit" });
        const width = Math.min(cols, 60);
        return _jsxs(Column, { theme: interfaceTheme(ui.capabilities), center: true, w: width, h: 12, children: [_jsxs(Row, { h: 2, children: [_jsx("text", { fg: 14, children: ' ░▒▓ NIGHTLINE' }), _jsxs("text", { grow: 1, align: "end", fg: 15, children: [online ? 2 : 1, ' of 3 online '] })] }), _jsx(FriendsPanel, { width: width, online: online, revision: revision }), _jsx(Row, { h: 2, justify: "center", children: _jsx(Button, { id: "toggle", h: 1, onActivate: toggle, children: "Enter  Toggle Finch" }) }), _jsxs("text", { align: "center", fg: 14, children: ["R Replay  M Motion ", motion.mode, "  Q Quit"] })] });
    }, {
        now, pointer: true, theme: themes.ocean,
        onKey({ key }, { motion, exit }) {
            const ch = key.ch?.toLowerCase();
            if (key.name === 'escape' || ch === 'q')
                return exit();
            if (ch === 'r')
                revision++;
            if (ch === 'm')
                motion.setMode({ full: 'reduced', reduced: 'off', off: 'full' }[motion.mode]);
        },
    });
}
