// Generated from checklist/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { runView, confirm } from '@lowtolerance/taf';
const tabs = ['All', 'Open', 'Done'];
const active = { fg: 0, bg: 6 };
const starter = ['Pick a station', 'Tune the receiver', 'Log the signal', 'Share the recording'];
// One independent, in-memory checklist per visit. The host still owns storage.
export function checklist(ui) {
    const tasks = starter.map((title, i) => ({ title, done: i === 0 }));
    let filter = 0, index = 0, draft = '', first = false;
    const visible = () => tasks.filter(task => filter === 0 || task.done === (filter === 2));
    function add() {
        if (!draft.trim())
            return;
        const task = { title: draft.trim(), done: false };
        if (first)
            tasks.unshift(task);
        else
            tasks.push(task);
        draft = '';
        if (filter === 2)
            filter = 0;
        index = visible().indexOf(task);
    }
    return runView(ui, ({ cols, rows, focus }) => {
        if (cols < 52 || rows < 16)
            return _jsx("text", { fg: 11, children: "Resize to 52x16 or press Esc" });
        const shown = visible();
        index = Math.min(index, Math.max(0, shown.length - 1));
        const selected = shown[index];
        const count = tasks.filter(task => task.done).length;
        const toggle = () => { if (selected)
            selected.done = !selected.done; };
        const remove = async () => {
            if (selected && await confirm(ui, 'Delete the selected task?', { title: 'Checklist' }))
                tasks.splice(tasks.indexOf(selected), 1);
        };
        return _jsx("box", { center: true, kind: "double", w: Math.min(76, cols), h: Math.min(22, rows), title: "CHECKLIST   /   TAF 0.2", fg: 14, titleStyle: { fg: 11 }, children: _jsxs("column", { padding: 1, fg: 7, children: [_jsxs("row", { h: 1, children: [_jsx("tabs", { id: "filter", accessibleLabel: "Filter tasks", items: tabs, selected: filter, focusStyle: active, onChange: ({ value }) => { filter = value; index = 0; } }), _jsxs("text", { grow: 1, align: "end", fg: 11, children: [count, " / ", tasks.length, " complete"] })] }), _jsx("progress", { value: tasks.length ? count / tasks.length : 0, fg: 6 }), _jsxs("row", { grow: 1, gap: 1, children: [_jsx("box", { grow: 1, kind: "single", title: "Tasks", fg: 8, children: shown.length
                                    ? _jsx("list", { id: "tasks", accessibleLabel: "Task list", items: shown.map(t => (t.done ? '[x] ' : '[ ] ') + t.title), selected: index, fg: 15, focusStyle: active, onChange: ({ value }) => { index = value; }, onActivate: toggle })
                                    : _jsx("text", { align: "center", fg: 7, children: "No tasks here" }) }), _jsx("box", { w: 15, kind: "single", title: "Actions", fg: 8, children: _jsx("menu", { id: "actions", accessibleLabel: "Task actions", fg: 14, focusStyle: active, items: [
                                        { label: 'Toggle', disabled: !selected, action: toggle },
                                        { label: 'Delete', disabled: !selected, action: remove },
                                        { label: 'New task', action: () => focus('draft') },
                                    ] }) })] }), _jsxs("row", { h: 1, gap: 1, children: [_jsx("input", { id: "draft", placeholder: "Type a new task", maxLength: 80, value: draft, fg: 15, grow: 1, onChange: ({ value }) => { draft = value; }, onActivate: add }), _jsx("button", { id: "add", disabled: !draft.trim(), fg: 11, onActivate: add, children: "Add" })] }), _jsx("checkbox", { id: "first", checked: first, onChange: ({ value }) => { first = value; }, children: "Add to top" }), _jsx("status", { align: "center", bg: 1, fg: 15, children: "Tab focus   Arrows move   Enter run   Esc quit" })] }) });
    }, {
        pointer: true, initialFocus: 'tasks',
        onKey({ key }, { exit }) {
            if (key.name === 'escape')
                exit(tasks);
        },
    });
}
