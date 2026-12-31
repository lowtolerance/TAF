// Generated from harbor-office/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { AppShell, DataGrid, TreeView, createTreeView, createDataGrid, Input, Text, Column, Surface, createSurface, interfaceTier, runView } from '@lowtolerance/taf';
import { hex } from '@lowtolerance/taf/term/screen';
// Keep our own harbor colors. Bright ink goes in the foreground on CP437.
const docks = [
    [4, 6, 11, 14, 15, 7],
    [17, 23, 222, 87, 231, 252],
    ['12294a', '134453', 'ffcf79', '67e6db', 'f4fbff', 'c7d9e5'].map(hex),
    ['0f2743', '0e414c', 'ffdd8e', '8dffeb', 'ffffff', 'd4e2ee'].map(hex),
].map(([navy, teal, gold, foam, white, mist]) => ({
    navy, teal, gold, foam, white,
    theme: { base: { fg: mist, bg: 0 }, field: { fg: mist, bg: 0 }, header: { fg: gold, bg: teal },
        placeholder: { fg: mist }, focus: { fg: 0, bg: 7 }, selected: { fg: white, bg: navy } },
}));
function band(cols, text, ink, paper, edge, compact = text) {
    const visible = text.length > cols ? compact : text;
    const frame = createSurface(cols, 1);
    frame.fill(0, 0, cols, 1, ' ', { fg: ink, bg: paper });
    const gap = cols - visible.length;
    const x = gap >= 6 ? 5 : gap > 1 ? 1 : 0;
    if (x === 5)
        frame.put(0, 0, '█▓▒░', { fg: edge, bg: paper });
    frame.put(x, 0, visible.slice(0, cols - x), { fg: ink, bg: paper });
    if (gap >= 10)
        frame.put(cols - 3, 0, '░▒▓', { fg: edge, bg: paper });
    return _jsx(Surface, { w: cols, h: 1, frame: frame, describe: () => text });
}
const ports = ['North Pier', 'South Dock', 'West Basin'];
const fleet = Array.from({ length: 120 }, (_, i) => ({
    number: i + 1, ship: ['Cormorant', 'Osprey', 'Heron', 'Egret'][i % 4] + ' ' + (i + 1),
    port: ports[i % 3], berth: (i * 17) % 131 + 1,
}));
export default function harborOffice(ui) {
    const tree = createTreeView([{ id: 'all', label: 'All vessels',
            children: () => ports.map((label, i) => ({ id: 'p' + i, label })) }]);
    const grid = createDataGrid({ rows: fleet, rowKey: 'number', columns: [
            { key: 'ship', label: 'Vessel', w: 16 }, { key: 'port', label: 'Port', w: 14 },
            { key: 'berth', label: 'Berth', w: 7, align: 'end' }
        ] });
    let side = 19, navigation = false, query = '', detail = '', port = 'All vessels';
    function select(item) {
        port = item.label;
        detail = '';
        grid.replace(item.id === 'all' ? fleet : fleet.filter(row => row.port === port));
    }
    return runView(ui, ctx => {
        const { cols, rows, focused } = ctx;
        if (rows < 5 || cols < 18)
            return _jsx(Text, { children: "Resize or Esc" });
        const narrow = cols < 48;
        const p = docks[interfaceTier(ui.capabilities)];
        const title = 'Harbor Office / ' + port;
        const help = detail || (narrow ? 'F2 panes  Esc quit' :
            'Tab focus  Space sort  +/- width  Enter berth  Esc quit');
        return _jsx(Column, { w: cols, h: rows, theme: p.theme, children: _jsx(AppShell, { id: "office", w: cols, h: rows, sideWidth: side, onResize: n => { side = n; }, minSide: 14, minMain: 33, showSidebar: navigation, focused: focused, header: band(cols, title, p.gold, p.navy, p.foam, 'Port / ' + port), footer: band(cols, help, p.white, p.teal, p.foam, detail || 'Tab focus  Space sort  Enter berth  Esc quit'), sidebar: bounds => _jsx(TreeView, { ...bounds, id: "ports", tree: tree, accessibleLabel: "Ports", onSelect: select, onActivate: item => { select(item); navigation = false; } }), children: ({ w, h }) => _jsxs(Column, { w: w, h: h, children: [_jsx(Input, { id: "filter", w: w, h: 1, accessibleLabel: "Filter vessels", placeholder: "Filter vessels", value: query, maxLength: 64, onChange: ({ value }) => { query = value; detail = ''; }, onActivate: () => { ctx.focus('ships'); } }), _jsx(DataGrid, { id: "ships", grid: grid, query: query, w: w, h: h - 1, resizable: true, accessibleLabel: "Vessels", emptyText: "No matching vessels", onSelect: () => { detail = ''; }, onActivate: ({ row }) => { detail = row.ship + ' / Berth ' + row.berth; } })] }) }) });
    }, { pointer: true, onKey({ key }, ctx) {
            if (key.name === 'escape') {
                if (detail)
                    detail = '';
                else
                    ctx.exit();
            }
            if (key.name === 'f2') {
                navigation = !navigation;
                detail = '';
            }
        } });
}
