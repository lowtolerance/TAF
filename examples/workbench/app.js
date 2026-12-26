// Generated from workbench/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Button, Column, FocusScope, Panel, Row, Status, Text, runView, themes, createContext, useContext, useEffect, useReducer, useRef, useState, } from '@lowtolerance/taf';
const liveClock = { now: () => performance.now(), setInterval, clearInterval };
const Clock = createContext(liveClock);
// Each call owns one stopwatch. An interval requests a fresh reading. The
// elapsed time comes from the clock, even if a slow terminal skips frames.
function useStopwatch() {
    const clock = useContext(Clock);
    const origin = useRef(0);
    const [running, setRunning] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => {
        if (!running)
            return;
        const handle = clock.setInterval(() => setElapsed(clock.now() - origin.current), 1000);
        return () => clock.clearInterval(handle);
    }, [clock, running]);
    function toggle() {
        if (running)
            setElapsed(clock.now() - origin.current);
        else
            origin.current = clock.now() - elapsed;
        setRunning(!running);
    }
    function reset() {
        setRunning(false);
        setElapsed(0);
    }
    return { running, elapsed, toggle, reset };
}
function time(ms) {
    const seconds = Math.floor(ms / 1000);
    const pair = n => String(Math.floor(n)).padStart(2, '0');
    return [pair(seconds / 3600), pair(seconds / 60 % 60), pair(seconds % 60)].join(':');
}
function Timer({ name, compact }) {
    const { running, elapsed, toggle, reset } = useStopwatch();
    const action = running ? 'Pause' : elapsed ? 'Resume' : 'Start';
    return (_jsxs(FocusScope, { id: name, as: "row", arrows: "horizontal", h: 1, gap: 1, children: [_jsx(Text, { grow: 1, fg: 15, children: name }), _jsx(Text, { w: 8, fg: running ? 10 : 11, children: time(elapsed) }), !compact && _jsx(Text, { w: 12, fg: running ? 10 : 7, children: running ? '  Running' : elapsed ? '  Paused' : '  Ready' }), _jsx(Button, { id: name + '-run', autoFocus: name === 'Design', w: 10, accessibleLabel: action + ' ' + name, onActivate: toggle, children: action }), _jsx(Button, { id: name + '-reset', accessibleLabel: 'Reset ' + name, onActivate: reset, children: "Reset" })] }));
}
function TimerList({ compact, children }) {
    return (_jsxs(Column, { h: 7, children: [_jsxs(Row, { h: 1, gap: 1, fg: 14, children: [_jsx(Text, { grow: 1, children: "TASK" }), _jsx(Text, { w: 8, children: "ELAPSED" }), !compact && _jsx(Text, { w: 12, children: "  STATE" }), _jsx(Text, { w: 20, children: "ACTIONS" })] }), _jsx(Text, { h: 1 }), _jsx(Column, { gap: 1, h: 5, children: children })] }));
}
function changeTasks(tasks, action) {
    if (action === 'reverse')
        return [...tasks].reverse();
    return tasks.includes('Review') ? tasks.filter(name => name !== 'Review') : [...tasks, 'Review'];
}
export function Workbench({ cols, rows, exit, clock = liveClock }) {
    const [tasks, change] = useReducer(changeTasks, ['Design', 'Build']);
    const review = tasks.includes('Review');
    const compact = cols < 64 || rows < 19;
    const small = cols < 40 || rows < 14;
    function shortcuts(event) {
        const { key } = event;
        if (key.name !== 'char' || key.ctrl || key.alt || event.defaultPrevented)
            return;
        const ch = key.ch.toLowerCase();
        if (ch !== 'r' && ch !== 'a')
            return;
        event.preventDefault();
        change(ch === 'r' ? 'reverse' : 'review');
    }
    // Keep the same children mounted across resizes, even below the minimum.
    return (_jsxs(Clock.Provider, { value: clock, children: [_jsx(Panel, { center: true, kind: "double", title: "WORKBENCH   /   SESSION TIMERS", fg: 14, w: small ? 0 : Math.min(74, cols), h: compact ? 14 : 19, onKey: shortcuts, children: _jsxs(Column, { padding: compact ? 0 : 1, fg: 7, children: [_jsxs(FocusScope, { id: "tools", as: "row", arrows: "horizontal", h: 1, gap: 1, children: [_jsx(Button, { id: "reverse", onActivate: () => change('reverse'), children: "Reverse" }), _jsx(Button, { id: "review", onActivate: () => change('review'), children: review ? 'Drop Review' : 'Add Review' }), _jsx(Button, { id: "quit", onActivate: () => exit(), children: "Quit" })] }), _jsx(Text, { h: 1 }), _jsx(TimerList, { compact: compact, children: tasks.map(name => _jsx(Timer, { name: name, compact: compact }, name)) }), _jsx(Text, { grow: 1, fg: 11, children: !compact && (review
                                ? 'Drop Review to clear its timer. The others keep their time.'
                                : 'Start a timer, then reverse the rows. Time follows the task.') }), _jsx(Text, { fg: 11, children: "R reverse   A toggle Review   Esc quit" }), _jsx(Status, { children: "Tab move   Left/Right   Enter select" })] }) }), small && _jsx(Text, { children: "Esc or resize to 40x14" })] }));
}
export default function workbench(ui, clock) {
    return runView(ui, ctx => _jsx(Workbench, { clock: clock, cols: ctx.cols, rows: ctx.rows, exit: ctx.exit }), {
        pointer: true, theme: themes.ocean,
        onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); },
    });
}
