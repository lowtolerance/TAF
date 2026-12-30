// Generated from ../packages/kit/example/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Column, Text, Status, themes, runView } from '@lowtolerance/taf';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { MenuBar, TreeView, SplitPane, DocumentView, createMenuBar, createTreeView, createReader } from '@lowtolerance/taf-kit';
// Source data is shared. Focus, expansion, bookmarks and commands belong to one caller.
const chapters = {
    welcome: ['The JSX field guide',
        'Start here', 'Build a terminal app from components. This guide is one you can take apart.',
        '1   Open a section', 'Choose Components or Input in the index. Press Right to expand a branch and Enter to read a page.',
        '2   Make room', 'Drag the divider, or Tab to it and use Left and Right. The reader wraps around the new width.',
        '3   Read the code', 'Open packages/kit/example/app.jsx and try changing the opening page. The preview reloads on save.'],
    hello: ['A first component', 'Counter.jsx',
        'export function Counter({value, add}) {\n  return <Button onActivate={add}>\n    Count {value}\n  </Button>\n}',
        'One value per caller', 'Create the counter inside the app. Pass its value and an action to Counter. Enter and a click reach the same action.',
        'Import the button', "import { Button } from '@lowtolerance/taf'"],
    split: ['Two panes, one view', 'Choose a size',
        'The first pane gets your preferred number of cells. The divider uses one. The second pane gets the rest.',
        'Keep the reader responsive', 'Pass a function as a child to receive its width and height. Give those dimensions to DocumentView.',
        'Keyboard', 'Tab to the divider. Home and End jump to the limits. Hold Shift with an arrow to move five cells.'],
    reader: ['A place in the text', 'Save a bookmark',
        'Save reader.anchor when the caller leaves a page. Restore it when the page reopens. A bookmark follows the source text through a change in width.',
        'Find a word', 'Use reader.find(query) to go to a literal match. Repeat to find the next one.',
        'Read a live log', 'Call reader.append(block) as new lines arrive. End turns on follow mode. Scroll up to pause it.'],
    keys: ['Keyboard controls', 'Move around',
        'Tab and Shift+Tab move between controls. In the index, Up and Down select a row. Right expands a branch and Left returns to its parent.',
        'Read', 'Up and Down scroll one line. Page Up and Page Down move a page. Home returns to the top.',
        'Menus', 'F10 opens the menu. Left and Right switch groups. Escape closes the menu and restores focus.'],
    drag: ['Dragging a surface', 'Use one stable id',
        '<Surface id="map" frame={map}\n  onDrag={trace} onPointer={pick} />',
        'Connect the dots', 'A slow link can combine moves. Draw from the previous cell to the new cell on each report. The last report includes the release position.',
        'Wait for release', 'For a reversible change, show a preview using the current drag. Commit when the action is end. Escape cancels the preview.'],
};
const article = id => createReader(chapters[id].flatMap((text, i) => [
    { id: 'line-' + i, text, style: i === 0 ? { fg: 14, at: 1 } : i % 2 ? { fg: 11 } : { fg: 7 } },
    ...(!i || !(i % 2) ? [{ id: 'space-' + i, text: '' }] : []),
]));
export default function guide(ui) {
    const pages = new Map();
    const leaf = id => ({ id, label: chapters[id][0] });
    const tree = createTreeView([
        { id: 'welcome', label: 'Welcome' },
        { id: 'components', label: 'Components', children: () => ['hello', 'split', 'reader'].map(leaf) },
        { id: 'input', label: 'Input', children: () => ['keys', 'drag'].map(leaf) },
    ]);
    let current, reader, preferred = 24;
    function open({ id }) {
        if (!pages.has(id))
            pages.set(id, article(id));
        current = id;
        reader = pages.get(id);
    }
    open(tree.selected);
    const bar = createMenuBar([
        { label: 'Guide', commands: createCommands([
                { id: 'page.start', key: 'w', label: 'Welcome', run: () => open({ id: 'welcome' }) },
                { id: 'page.keys', key: 'k', label: 'Keyboard controls', run: () => open({ id: 'keys' }) },
            ]) },
        { label: 'View', commands: createCommands([
                { id: 'view.reset', key: 'r', label: 'Reset divider', run: () => { preferred = 24; } },
                { id: 'view.read', key: 'n', label: 'Narrow index', run: () => { preferred = 14; } },
            ]) },
    ]);
    return runView(ui, ({ cols, rows, focused, drag }) => {
        if (cols < 36 || rows < 12)
            return _jsx(Text, { children: "Resize to 36 x 12 or press Q" });
        const size = Math.min(preferred, cols - 21);
        const hint = drag ? 'Release to resize   Esc cancels' :
            focused === 'split' ? 'Arrows resize  Home / End  Tab next' :
                focused === 'page' ? 'Arrows scroll  Home / End  Tab next' :
                    'Enter opens   Tab moves   F10 menu';
        const position = drag ? Math.max(12, Math.min(cols - 21, size + drag.col - drag.startCol)) : size;
        return (_jsxs(Column, { children: [_jsx(Status, { label: '  TAF  /  FIELD GUIDE' + '  '.repeat(cols >= 55 ? 3 : 1) + 'JSX   1.4', fg: 0, bg: 14 }), _jsx(MenuBar, { id: "menus", bar: bar }), _jsxs(SplitPane, { id: "split", w: cols, h: rows - 4, size: size, minFirst: 12, minSecond: 20, focused: focused, onResize: n => { preferred = n; }, accessibleLabel: "Index width", children: [_jsxs(Column, { grow: 1, children: [_jsx(Text, { fg: focused === 'index' ? 14 : 8, children: " INDEX" }), _jsx(TreeView, { tree: tree, id: "index", grow: 1, accessibleLabel: "Chapters", onActivate: open })] }), ({ w, h }) => _jsx(Column, { padding: 1, h: h, children: _jsx(DocumentView, { id: "page", reader: reader, wrap: "word", focused: focused, w: w - 2, h: h - 2, accessibleLabel: "Page" }) })] }), _jsx(Text, { fg: 11, h: 1, overflow: "clip", children: hint }), _jsx(Status, { label: ' Index ' + position + '  /  ' + (cols - position - 1) + ' Page    Q quit' })] }));
    }, {
        pointer: true, initialFocus: 'index', theme: themes.ocean,
        onKey(event, { exit }) {
            if (bar.onKey(event))
                return;
            if (event.key.name === 'char' && event.key.ch?.toLowerCase() === 'q')
                exit({ page: current, size: preferred });
        },
    });
}
