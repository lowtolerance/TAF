// Generated from workbench/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { interfaceTheme, Button, Column, Container, FocusScope, Panel, Row, Status, Text, matchesSize, runView, themes, createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, } from '@lowtolerance/taf';
import { createLocale } from '@lowtolerance/taf/locale';
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
const liveClock = { now: () => performance.now(), setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => clearInterval(id) };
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
function Timer({ name, text }) {
    const { running, elapsed, toggle, reset } = useStopwatch();
    const task = text('workbench.' + name.toLowerCase());
    const action = text(running ? 'workbench.pause' : elapsed ? 'workbench.resume' : 'workbench.start');
    const state = text(running ? 'workbench.running' : elapsed ? 'workbench.paused' : 'workbench.ready');
    const display = time(elapsed);
    return (_jsxs(FocusScope, { id: name, as: "row", arrows: "horizontal", h: 1, gap: 1, children: [_jsx(Text, { grow: 1, fg: 15, children: task }), _jsx(Text, { w: 8, fg: running ? 10 : 11, children: display }), _jsx(Text, { w: 12, hidden: true, responsive: showState, fg: running ? 10 : 7, children: '  ' + state }), _jsxs(Row, { w: 20, gap: 1, children: [_jsx(Button, { id: name + '-run', autoFocus: name === 'Design', grow: 1, accessibleLabel: text('workbench.timerAction', { action, task }), accessibleDescription: state, onActivate: toggle, children: action }), _jsx(Button, { id: name + '-reset', accessibleLabel: text('workbench.resetTask', { task }), accessibleDescription: text('workbench.resetHint'), onActivate: reset, children: text('workbench.reset') })] })] }));
}
// Keep the state column and its heading in sync across all timer rows.
const showState = { roomy: { hidden: false } };
const sizes = { roomy: { minCols: 64, minRows: 19 } };
function TimerList({ text, children }) {
    return (_jsxs(Column, { h: 7, children: [_jsxs(Row, { h: 1, gap: 1, fg: 14, children: [_jsx(Text, { grow: 1, children: text('workbench.task') }), _jsx(Text, { w: 8, children: text('workbench.elapsed') }), _jsx(Text, { w: 12, hidden: true, responsive: showState, children: '  ' + text('workbench.state') }), _jsx(Text, { w: 20, children: text('workbench.actions') })] }), _jsx(Text, { h: 1 }), _jsx(Column, { gap: 1, h: 5, children: children })] }));
}
function changeTasks(tasks, action) {
    if (action === 'reverse')
        return [...tasks].reverse();
    return tasks.includes('Review') ? tasks.filter(name => name !== 'Review') : [...tasks, 'Review'];
}
export function Workbench({ theme, cols, rows, exit, clock = liveClock, locale, plain = false }) {
    const [tasks, change] = useReducer(changeTasks, ['Design', 'Build']);
    const { text } = useMemo(() => createLocale({ locale, catalogs: { en, es } }), [locale]);
    const language = text('workbench.language');
    const title = text('workbench.title');
    const Frame = plain ? Column : Panel;
    const review = tasks.includes('Review');
    const small = !matchesSize({ cols, rows }, { minCols: 40, minRows: 14 });
    const height = matchesSize({ cols, rows }, sizes.roomy) ? 19 : 14;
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
    return (_jsxs(Clock.Provider, { value: clock, children: [_jsx(Container, { theme: theme, center: true, w: small ? 0 : Math.min(74, cols), h: height, breakpoints: sizes, children: _jsxs(Frame, { language: language, ...(plain ? {} : { kind: 'double', title }), fg: 14, grow: 1, onKey: shortcuts, children: [plain && _jsx(Text, { h: 1, children: title }), _jsxs(Column, { grow: 1, responsive: { roomy: { padding: 1 } }, fg: 7, children: [_jsxs(FocusScope, { id: "tools", as: "row", arrows: "horizontal", h: 1, gap: 1, children: [_jsx(Button, { id: "reverse", accessibleDescription: text('workbench.reverseHint'), onActivate: () => change('reverse'), children: text('workbench.reverse') }), _jsx(Button, { id: "review", accessibleDescription: text(review ? 'workbench.dropHint' : 'workbench.addHint'), onActivate: () => change('review'), children: text(review ? 'workbench.drop' : 'workbench.add') }), _jsx(Button, { id: "quit", accessibleDescription: text('workbench.quitHint'), onActivate: () => exit(), children: text('workbench.quit') })] }), _jsx(Text, { h: 1 }), _jsx(TimerList, { text: text, children: tasks.map(name => _jsx(Timer, { name: name, text: text }, name)) }), _jsx(Column, { grow: 1, children: _jsx(Text, { fg: 11, hidden: true, responsive: showState, children: text(review ? 'workbench.withReview' : 'workbench.withoutReview') }) }), _jsx(Text, { fg: 11, children: text('workbench.shortcuts') }), _jsx(Status, { children: text('workbench.navigation') })] })] }) }), small && _jsx(Text, { language: language, children: text('workbench.resize') })] }));
}
export default function workbench(ui, clock) {
    return runView(ui, ctx => _jsx(Workbench, { theme: interfaceTheme(ui.capabilities), clock: clock, cols: ctx.cols, rows: ctx.rows, exit: ctx.exit, locale: ui.services.locale, plain: ui.capabilities?.plain || ui.services.plain === true }), {
        pointer: true, theme: themes.ocean,
        onKey({ key }, { exit }) { if (key.name === 'escape')
            exit(); },
    });
}
