// Generated from ../packages/kit/document.jsx with npm run build:jsx.
import { jsx as _jsx } from "@lowtolerance/taf/jsx-runtime";
import { message } from './messages.js';
import { createTheme, draw, Surface } from '@lowtolerance/taf';
import { Screen, REVERSE, UNDERLINE } from '@lowtolerance/taf/term/screen';
import { measure } from '@lowtolerance/taf/term/measure';
import { createDocument } from '@lowtolerance/taf/ui/document';
const readers = new WeakMap();
const position = ({ id, offset }) => ({ id, offset });
const validSize = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
function* paragraphs(value) {
    if (value.length > 8_388_608)
        throw RangeError('Reader limit exceeded');
    let start = 0, line = 1;
    for (const match of value.matchAll(/\r\n?|\n/g)) {
        yield { id: 'line-' + line++, text: value.slice(start, match.index) };
        start = match.index + match[0].length;
    }
    yield { id: 'line-' + line, text: value.slice(start) };
}
// Replace only the separating space, in a temporary copy. The original
// UTF-16 offsets still address the same characters for search and bookmarks.
function wordWrap(text, width, profile) {
    if (!text.includes(' '))
        return text;
    const parts = [];
    let cells = 0, start = 0, space = -1, afterSpace = 0;
    for (const run of measure(text, profile)) {
        const i = run.start;
        if (text[i] === '\n' || text[i] === '\r') {
            cells = 0;
            space = -1;
            continue;
        }
        if (cells && text[i] === ' ' && run.end === i + 1 && text[i - 1] !== ' ' &&
            i + 1 < text.length && !/[ \r\n]/.test(text[i + 1])) {
            space = i;
            afterSpace = cells + 1;
        }
        if (cells && cells + run.cells > width) {
            if (space < 0)
                cells = 0;
            else {
                parts.push(text.slice(start, space));
                start = space + 1;
                space = -1;
                if (start === run.end) {
                    cells = 0;
                    continue;
                }
                cells -= afterSpace;
            }
        }
        cells += Math.min(run.cells, width);
    }
    return parts.length ? [...parts, text.slice(start)].join('\n') : text;
}
// The public document viewport pages forward. For reverse navigation,
// retain a ring of the last N row starts in one pass over the block.
// Paging from the start on every upward step is costly at narrow widths.
function preceding(text, width, profile, limit, count) {
    const starts = [0];
    let n = 1, cells = 0;
    for (const run of measure(text, profile)) {
        if (run.start >= limit)
            break;
        const newline = text[run.start] === '\n' || text[run.start] === '\r';
        if (newline || cells && cells + run.cells > width) {
            const offset = newline ? run.end : run.start;
            if (offset >= limit)
                break;
            starts[n++ % count] = offset;
            cells = 0;
        }
        if (!newline)
            cells += Math.min(run.cells, width);
    }
    return { offset: starts[n < count ? 0 : n % count], length: starts.length };
}
// Keep stable source positions. Only lay out blocks in the requested page.
export function createReader(source, { anchor, follow = false } = {}) {
    if (typeof follow !== 'boolean')
        throw TypeError('Expected a follow flag');
    const blocks = [], index = new Map();
    let units = 0, cells = 0, top, search;
    function append(block) {
        const { id, frame, style } = block;
        const text = frame ? block.alt : block.text;
        const keys = frame ? ['id', 'frame', 'alt'] : ['id', 'text', 'style'];
        if (Object.keys(block).some(k => !keys.includes(k)) || index.has(id))
            throw TypeError('Unexpected or duplicate reader block');
        createDocument([{ id, text }]); // Apply the framework's block and id limits on ingestion.
        if (blocks.length >= 100_000 || units + text.length > 8_388_608)
            throw RangeError('Reader limit exceeded');
        let art;
        if (frame) {
            if (!validSize(frame.cols, 300) || !validSize(frame.rows, 120) ||
                cells + frame.cols * frame.rows > 65_536 || !text.trim() || text.length > 512)
                throw RangeError('Invalid reader artwork or alt text');
            // Only accept already rendered, bounded frames. Validate and copy through
            // TAF so later caller mutations cannot alter the accepted cell data.
            art = new Screen(frame.cols, frame.rows);
            draw(art, _jsx(Surface, { frame: frame }));
            cells += frame.cols * frame.rows;
        }
        const ink = style === undefined ? undefined : createTheme({ base: style }).base;
        units += text.length;
        index.set(id, blocks.length);
        blocks.push({ id, text, art, ink });
        top ??= { id, offset: 0 };
    }
    function restore({ id, offset }) {
        const block = blocks[index.get(id)];
        if (!block || !Number.isSafeInteger(offset) || offset < 0 ||
            offset > (block.art ? block.art.rows - 1 : block.text.length))
            throw RangeError('Invalid reader bookmark');
        top = { id, offset };
        follow = false;
        search = undefined;
    }
    function find(query) {
        if (typeof query !== 'string' || !query || query.length > 256)
            throw RangeError('Invalid reader query');
        const previous = search?.query === query ? search : undefined;
        const first = previous?.index ?? 0;
        // Literal search, at most one full pass plus the starting block.
        for (let n = 0; n < blocks.length + Number(!!previous); n++) {
            const i = (first + n) % blocks.length, block = blocks[i];
            const offset = block.text.indexOf(query, n || !previous ? 0 : previous.offset + 1);
            if (offset < 0)
                continue;
            search = { query, index: i, offset };
            top = { id: block.id, offset: block.art ? 0 : offset };
            follow = false;
            return position(top);
        }
        search = undefined;
    }
    for (const block of typeof source === 'string' ? paragraphs(source) : source)
        append(block);
    if (anchor !== undefined)
        restore(anchor);
    const reader = Object.freeze({
        append, restore, find,
        get anchor() { return top && position(top); },
        get following() { return follow; },
        follow(enabled) {
            if (typeof enabled !== 'boolean')
                throw TypeError('Expected a follow flag');
            follow = enabled;
            search = undefined;
        },
    });
    readers.set(reader, (width, height, profile, wrap) => {
        const layoutText = block => wrap === 'word' ? wordWrap(block.text, width, profile) : block.text;
        function page(count) {
            const rows = [];
            if (!top)
                return rows;
            for (let i = index.get(top.id); i < blocks.length && rows.length < count; i++) {
                const block = blocks[i], { id, art } = block;
                let from = id === top.id ? top : { id, offset: 0 };
                if (art) {
                    for (let offset = from.offset; offset < art.rows && rows.length < count; offset++)
                        rows.push({ id, offset, block });
                }
                else {
                    const doc = createDocument([{ id, text: layoutText(block) }]);
                    do {
                        const { lines, next } = doc.viewport({ width, profile, anchor: from, height: Math.min(120, count - rows.length) });
                        for (const line of lines)
                            rows.push({ ...line, block });
                        from = next;
                    } while (from && rows.length < count);
                }
            }
            return rows;
        }
        // Walk back from a displayed row boundary, or from EOF for follow mode.
        // Keep just the last requested positions, even for a tall wrapped block.
        function before(boundary, count) {
            let answer;
            for (let i = boundary ? index.get(boundary.id) : blocks.length - 1; i >= 0; i--) {
                const block = blocks[i], { id, art } = block;
                const limit = id === boundary?.id ? boundary.offset : Infinity;
                if (!limit)
                    continue;
                if (art) {
                    const end = Math.min(limit, art.rows);
                    answer = { id, offset: Math.max(0, end - count) };
                    count -= end;
                }
                else {
                    const tail = preceding(layoutText(block), width, profile, limit, count);
                    answer = { id, offset: tail.offset };
                    count -= tail.length;
                }
                if (count <= 0)
                    break;
            }
            return answer;
        }
        function move(steps) {
            const rows = page(steps < 0 ? 1 : height + steps);
            if (!rows.length)
                return false;
            const next = steps < 0 ? before(rows[0], -steps)
                : rows.length > height && position(rows[rows.length - height]);
            if (!next)
                return false;
            restore(next);
            return true;
        }
        function key(event) {
            const { name, ctrl, alt } = event.key;
            if (event.defaultPrevented || ctrl || alt || !blocks.length)
                return;
            const jump = Math.max(1, height - 1);
            switch (name) {
                case 'up':
                    if (!move(-1))
                        return;
                    break;
                case 'down':
                    if (!move(1))
                        return;
                    break;
                case 'pageup':
                    move(-jump);
                    break;
                case 'pagedown':
                    move(jump);
                    break;
                case 'home':
                    restore({ id: blocks[0].id, offset: 0 });
                    break;
                case 'end':
                    reader.follow(true);
                    top = before(undefined, height);
                    break;
                default: return;
            }
            event.preventDefault();
            event.stopPropagation();
        }
        if (follow)
            top = before(undefined, height);
        const rows = page(height);
        return { rows, move, key, highlight: !!search };
    });
    return reader;
}
export function DocumentView({ id, reader, w, h: height, x, y, encoding = 'utf8', wrap = 'grapheme', locale, accessibleLabel = message(locale, 'kit.document'), disabled, focused }) {
    if (!validSize(w, 300) || !validSize(height, 120))
        throw RangeError('Invalid reader viewport');
    if (typeof id !== 'string' || !id || !readers.has(reader) || !['utf8', 'cp437'].includes(encoding))
        throw TypeError('Expected a document id, reader and supported encoding');
    if (!['grapheme', 'word'].includes(wrap))
        throw TypeError('Invalid reader wrap mode');
    const profile = { width: 'grapheme', encoding };
    const { rows, move, key, highlight } = readers.get(reader)(w, height, profile, wrap);
    const frame = new Screen(w, height), description = [accessibleLabel];
    if (reader.following)
        description.push(message(locale, 'kit.following'));
    if (highlight)
        description.push(message(locale, 'kit.match'));
    for (let row = 0; row < rows.length; row++) {
        const { block, offset, text } = rows[row];
        if (block.art) {
            description.push(block.text);
            draw(frame, _jsx(Surface, { y: row - offset, frame: block.art }));
            row += block.art.rows - offset - 1;
            continue;
        }
        description.push(text);
        const { fg, bg, at = 0 } = block.ink ?? {};
        const attr = row ? at : at | (highlight ? REVERSE : 0) | (focused === id ? UNDERLINE : 0);
        let col = 0;
        for (const run of measure(text, profile)) {
            frame.set(col++, row, run.display, fg, bg, attr);
            if (run.cells === 2)
                frame.set(col++, row, '', fg, bg, attr);
        }
    }
    return _jsx(Surface, { id: id, x: x, y: y, w: w, h: height, frame: frame, disabled: disabled, focusable: true, describe: () => description.join(' '), onKey: key, onPointer: event => event.action === 'click' || move(event.deltaRows) });
}
