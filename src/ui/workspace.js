// Generated from ../src/ui/workspace.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { message } from './workspace-messages.js';
import { Screen, REVERSE } from '../term/screen.js';
const Column = 'column', Row = 'row', Surface = 'surface';
function checkLabel(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 256)
        throw TypeError('Expected a nonempty label of at most 256 characters');
}
// Keep the cache private to this instance. A rejected load (including a
// malformed batch) changes neither the visible rows nor the reserved IDs.
export function createTreeView(roots) {
    const ids = new Set();
    function branch(nodes, parent) {
        const depth = parent ? parent.depth + 1 : 0;
        if (!Array.isArray(nodes) || ids.size + nodes.length > 4096 || (depth > 32 && nodes.length))
            throw RangeError('Expected an array within the tree size and depth limits');
        const batch = new Set();
        const rows = Array.from(nodes, node => {
            const { id, label, children } = node;
            checkLabel(label);
            if (typeof id !== 'string' || !id || id.length > 128 || ids.has(id) || batch.has(id))
                throw TypeError('Invalid or duplicate tree ID');
            if (children !== undefined && typeof children !== 'function')
                throw TypeError('Expected a child loader');
            batch.add(id);
            return { node, parent, depth, expanded: false };
        });
        for (const id of batch)
            ids.add(id);
        return rows;
    }
    const top = branch(roots);
    let selected = top[0];
    function render({ id, locale, accessibleLabel = message(locale, 'kit.tree'), onSelect, onActivate, onError, ...layout }) {
        const rows = [];
        function visit(entries) {
            for (const row of entries) {
                rows.push(row);
                if (row.expanded)
                    visit(row.children);
            }
        }
        visit(top);
        if (!rows.length)
            return _jsx("status", { ...layout, id: id, label: message(locale, 'kit.emptyTree', { label: accessibleLabel }) });
        async function select(row) {
            if (row === selected)
                return;
            selected = row;
            await onSelect?.(row.node);
        }
        async function expand(row) {
            try {
                row.children ??= branch(await row.node.children(), row);
                row.expanded = row.children.length > 0;
            }
            catch (error) {
                if (!onError)
                    throw error;
                await onError(error, row.node);
            }
        }
        function onActivateRow({ value }) {
            const row = rows[value];
            if (!row.node.children)
                return onActivate?.(row.node);
            if (!row.expanded)
                return expand(row);
            row.expanded = false;
        }
        function onKey(event) {
            const { key } = event;
            if (event.defaultPrevented || key.ctrl || key.alt || !['left', 'right'].includes(key.name))
                return;
            event.preventDefault();
            event.stopPropagation();
            if (key.name === 'left') {
                if (selected.expanded)
                    selected.expanded = false;
                else if (selected.parent)
                    return select(selected.parent);
            }
            else if (selected.expanded)
                return select(selected.children[0]);
            else if (selected.node.children)
                return expand(selected);
        }
        const state = !selected.node.children ? 'leaf' : selected.children?.length === 0 ? 'empty' :
            selected.expanded ? 'expanded' : 'collapsed';
        const items = rows.map(row => {
            const mark = !row.node.children ? '  ' : row.expanded ? '- ' : row.children?.length === 0 ? '. ' : '+ ';
            // Indent shallow paths normally, leaving room for names in narrow panes.
            const indent = row.depth > 3 ? '    ..' : '  '.repeat(row.depth);
            return indent + mark + row.node.label;
        });
        return (_jsx("menu", { ...layout, id: id, selected: rows.indexOf(selected), items: items, accessibleLabel: message(locale, 'kit.selection', { label: accessibleLabel, level: selected.depth + 1,
                state: message(locale, 'kit.' + state) }), onChange: ({ value }) => select(rows[value]), onActivate: onActivateRow, onKey: onKey }));
    }
    return Object.freeze({ render, get selected() { return selected?.node; } });
}
export function TreeView({ tree, ...props }) {
    return tree.render(props);
}
const integer = n => Number.isSafeInteger(n) && n >= 1;
// A controlled divider. The press cell never moves during capture. Even a
// client that reports only the two endpoints can make the same adjustment.
export function SplitPane({ id, w, h, axis = 'columns', size, minFirst = 1, minSecond = 1, children, onResize, locale, accessibleLabel = message(locale, 'kit.divider'), focused, disabled, x, y }) {
    const across = axis === 'columns';
    const available = (across ? w : h) - 1;
    if (!['columns', 'rows'].includes(axis) || !integer(w) || w > 300 || !integer(h) || h > 120 ||
        available < 2 || !integer(size) || !integer(minFirst) || !integer(minSecond))
        throw RangeError('Invalid split pane dimensions');
    if (typeof id !== 'string' || !id || !Array.isArray(children) || children.length !== 2 ||
        typeof onResize !== 'function')
        throw TypeError('Expected a divider id, two panes and onResize');
    const fits = minFirst + minSecond <= available;
    const low = fits ? minFirst : 1;
    const high = available - (fits ? minSecond : 1);
    const clamp = n => Math.min(high, Math.max(low, n));
    const first = clamp(size);
    function resize(n) {
        const next = clamp(n);
        if (next !== first)
            return onResize(next);
    }
    const back = across ? 'left' : 'up', forward = across ? 'right' : 'down';
    function key(e) {
        const { name, shift, alt, ctrl } = e.key;
        if (e.defaultPrevented || alt || ctrl || ![back, forward, 'home', 'end'].includes(name))
            return;
        e.preventDefault();
        e.stopPropagation();
        const step = shift ? 5 : 1;
        return resize(name === 'home' ? low : name === 'end' ? high : first + (name === back ? -step : step));
    }
    function drag(e) {
        if (e.action === 'end')
            return resize(first + (across ? e.col - e.startCol : e.row - e.startRow));
    }
    function pane(child, extent) {
        const bounds = across ? { w: extent, h } : { w, h: extent };
        return _jsx(Column, { ...bounds, children: typeof child === 'function' ? child(bounds) : child });
    }
    const Stack = across ? Row : Column;
    const frame = new Screen(across ? 1 : w, across ? h : 1);
    const ink = { at: focused === id ? REVERSE : 0 };
    frame.fill(0, 0, frame.cols, frame.rows, across ? '│' : '─', ink);
    frame.set(Math.floor(frame.cols / 2), Math.floor(frame.rows / 2), '╬', -1, -1, ink.at);
    return (_jsxs(Stack, { w: w, h: h, x: x, y: y, disabled: disabled, children: [pane(children[0], first), _jsx(Surface, { id: id, focusable: true, frame: frame, onKey: key, onDrag: drag, describe: () => message(locale, 'kit.' + axis, { label: accessibleLabel, size: first }) }), pane(children[1], available - first)] }));
}
// Index identities once per replacement. Only a changed search visits every
// searchable cell. The existing Table owns the visible window and sort order.
export function createDataGrid({ rows, columns, rowKey }) {
    if (!Array.isArray(columns) || !columns.length || columns.length > 128 ||
        !(typeof rowKey === 'function' || typeof rowKey === 'string' || Number.isSafeInteger(rowKey)))
        throw TypeError('Expected grid columns and row key');
    const fields = columns.map((c, i) => typeof c === 'string' ? { label: c, key: i } : { ...c, key: c.key ?? i });
    let source, ids, selected, cache;
    const sizes = new Map();
    function replace(next) {
        if (!Array.isArray(next) || next.length > 100000)
            throw RangeError('Expected up to 100000 rows');
        const batch = new Map();
        const copy = Array.from(next, (row, index) => {
            if (!row || typeof row !== 'object')
                throw TypeError('Expected grid row');
            const id = typeof rowKey === 'function' ? rowKey(row) : Object.hasOwn(row, rowKey) ? row[rowKey] : undefined;
            if (!(Number.isSafeInteger(id) || typeof id === 'string' && id.length && id.length <= 256) || batch.has(id))
                throw TypeError('Invalid or duplicate grid key');
            const entry = { id, row, index };
            batch.set(id, entry);
            return entry;
        });
        source = copy;
        ids = batch;
        cache = undefined;
        if (!ids.has(selected))
            selected = source[0]?.id;
    }
    replace(rows);
    function resize(column, width) {
        if (!Number.isInteger(column) || !fields[column] || !integer(width) || width > 300)
            throw RangeError('Invalid grid column or width');
        sizes.set(column, width);
    }
    function filtered(query) {
        if (typeof query !== 'string' || query.length > 256)
            throw TypeError('Invalid grid search');
        const term = query.trim().toLowerCase();
        if (cache?.term === term)
            return cache;
        const entries = term ? source.filter(({ row }) => fields.some(({ key, searchable }) => searchable !== false && Object.hasOwn(row, key) && String(row[key] ?? '').toLowerCase().includes(term))) : source;
        const positions = new Map(entries.map(({ id }, i) => [id, i]));
        return cache = { term, entries, positions, rows: entries.map(e => e.row), keys: entries.map(e => e.id) };
    }
    function render({ query = '', onSelect, onActivate, resizable = false, ...layout }) {
        const page = filtered(query);
        const specs = fields.map((c, i) => sizes.has(i) ? { ...c, w: sizes.get(i), grow: 0 } : c);
        function choose(index, callback) {
            const entry = page.entries[index];
            if (!entry || ids.get(entry.id) !== entry)
                return;
            selected = entry.id;
            return callback?.({ ...entry });
        }
        return _jsx("table", { ...layout, rows: page.rows, gridKeys: page.keys, columns: specs, selected: page.positions.get(selected) ?? 0, resizeGridColumn: resizable ? resize : undefined, onChange: ({ value }) => choose(value, onSelect), onActivate: ({ value }) => choose(value, onActivate) });
    }
    return Object.freeze({ render, replace, resize, get selectedKey() { return selected; } });
}
export function DataGrid({ grid, ...props }) {
    return grid.render(props);
}
function renderPane(child, w, h) {
    return typeof child === 'function' ? child({ w, h }) : child;
}
// Allocate the body first. Suppress optional chrome before losing the last row.
// A compact layout never calls the hidden pane renderer.
export function AppShell({ id, w, h, header, footer, sidebar, children, sideWidth = 20, minSide = 10, minMain = 24, showSidebar = false, onResize, focused, locale, dividerLabel }) {
    if (!id || typeof id !== 'string' || !integer(w) || !integer(h) || w > 300 || h > 120 ||
        !integer(sideWidth) || !integer(minSide) || !integer(minMain))
        throw RangeError('Invalid shell dimensions or id');
    const title = header != null && h >= 3;
    const status = footer != null && h >= 2;
    const height = h - Number(title) - Number(status);
    const paired = sidebar != null && w >= minSide + 1 + minMain;
    const extent = Math.min(w - minMain, Math.max(minSide, sideWidth));
    const body = paired && !onResize ?
        _jsxs("row", { w: w, h: height, children: [_jsx("column", { w: extent, h: height, children: renderPane(sidebar, extent, height) }), _jsx("column", { w: w - extent, h: height, children: renderPane(children, w - extent, height) })] }) : paired ?
        _jsxs(SplitPane, { id: id + '/divider', w: w, h: height, size: sideWidth, minFirst: minSide, minSecond: minMain, onResize: onResize, focused: focused, locale: locale, accessibleLabel: dividerLabel, children: [sidebar, children] }) :
        _jsx("column", { w: w, h: height, children: renderPane(showSidebar && sidebar != null ? sidebar : children, w, height) });
    return _jsxs("column", { id: id, w: w, h: h, children: [title && _jsx("column", { w: w, h: 1, children: renderPane(header, w, 1) }), body, status && _jsx("column", { w: w, h: 1, children: renderPane(footer, w, 1) })] });
}
