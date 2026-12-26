// Generated from office/deck.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
// Deck: presentations with live slides, speaker notes and a full-screen show.
import { Timeline, runView } from '@lowtolerance/taf';
import { strWidth } from '@lowtolerance/taf/term/width';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { block, textOf } from './markdown.js';
import { cut, flow } from './flow.js';
import { chartSource } from './charts.js';
import { Pane, textCommands, textTools } from './pane.js';
import { Rich } from './rich.js';
import { fromDocument, layoutSlide, layouts, loadDeck, renderSlide, saveDeck, slideBackground, steps, titleOf, transitions } from './slides.js';
import { slideThemes } from './theme.js';
import { tableText } from './write.js';
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const names = { midnight: 'Midnight', paper: 'Paper', signal: 'Signal', forest: 'Forest', mono: 'Mono' };
const layoutNames = { auto: 'Automatic', title: 'Title', content: 'Heading and content', center: 'Centered' };
const motions = { wipe: 'Wipe', slide: 'Slide', wipeDown: 'Wipe down', slideDown: 'Slide down', none: 'None' };
const emptySlide = () => ({ layout: 'auto', build: false, body: { blocks: [block('h', '', { level: 2 }), block('ul', '', { indent: 0 })], links: [''] }, notes: { blocks: [block('p')], links: [''] } });
export class Deck {
    kind = 'deck';
    constructor(app, { name = 'Untitled.deck', path, text, document } = {}) {
        Object.assign(this, { app, name, path, index: 0, focus: 'slide', top: 0, log: [], undone: [] });
        const deck = document ? { title: '', theme: 'midnight', transition: 'wipe', extra: [], slides: fromDocument(document.blocks, document.links) }
            : text ? loadDeck(text) : { title: '', theme: 'midnight', transition: 'wipe', extra: [], slides: [{ ...emptySlide(), body: { blocks: [block('h', '', { level: 1 }), block('p')], links: [''] } }] };
        this.meta = { title: deck.title, theme: deck.theme, transition: deck.transition, extra: deck.extra };
        this.slides = deck.slides.map(slide => this.wrap(slide));
        this.mark = text ? this.version() : document ? undefined : this.version();
    }
    wrap({ layout, build, body, notes }) {
        const slide = { layout, build, rich: new Rich(body), notes: new Rich(notes, { plain: true }) };
        for (const rich of [slide.rich, slide.notes])
            rich.onStep = () => {
                this.log.push({ rich });
                if (this.log.length > 600)
                    this.log.shift();
                this.undone = [];
            };
        return slide;
    }
    get slide() { return this.slides[this.index]; }
    get rich() { return this.focus === 'notes' ? this.slide.notes : this.slide.rich; }
    // Plain data for layout and saving. Text lives in the Rich models.
    data() {
        return { ...this.meta, slides: this.slides.map(slide => this.view(slide)) };
    }
    view(slide) {
        return { layout: slide.layout, build: slide.build, body: { ...slide.rich.doc, blocks: slide.rich.blocks }, notes: { ...slide.notes.doc, blocks: slide.notes.blocks } };
    }
    version() { return [this.meta, ...this.slides.flatMap(s => [s.layout, s.build, s.rich.blocks, s.notes.blocks])]; }
    get dirty() { const now = this.version(); return !this.mark || now.length !== this.mark.length || now.some((v, i) => v !== this.mark[i]); }
    markSaved() { this.mark = this.version(); }
    serialize() { return saveDeck(this.data()); }
    change(patch) {
        const before = { slides: this.slides, meta: this.meta, index: this.index };
        Object.assign(this, patch);
        this.log.push({ before, after: { slides: this.slides, meta: this.meta, index: this.index } });
        this.undone = [];
    }
    travel(from, to, back) {
        for (let step = from.pop(); step; step = from.pop()) {
            if (!step.rich) {
                Object.assign(this, back ? step.before : step.after);
                to.push(step);
                return true;
            }
            const at = this.slides.findIndex(s => s.rich === step.rich || s.notes === step.rich);
            if (at < 0 || !(back ? step.rich.undo() : step.rich.redo()))
                continue;
            this.index = at;
            this.focus = this.slides[at].notes === step.rich ? 'notes' : 'slide';
            to.push(step);
            return true;
        }
        return false;
    }
    undo() { return this.travel(this.log, this.undone, true); }
    redo() { return this.travel(this.undone, this.log, false); }
    select(index) { this.index = clamp(index, 0, this.slides.length - 1); }
    insert(slide, at = this.index + 1) {
        this.change({ slides: [...this.slides.slice(0, at), this.wrap(slide), ...this.slides.slice(at)], index: at });
    }
    add() { this.insert(emptySlide()); this.focus = 'slide'; }
    duplicate() { this.insert(this.view(this.slide)); }
    remove() {
        if (this.slides.length === 1)
            return this.app.say('A deck keeps at least one slide');
        this.change({ slides: this.slides.filter((_, i) => i !== this.index), index: Math.min(this.index, this.slides.length - 2) });
        this.app.say('Deleted the slide. Ctrl+Z brings it back.');
    }
    shift(by) {
        const to = this.index + by;
        if (to < 0 || to >= this.slides.length)
            return;
        const slides = [...this.slides];
        slides.splice(to, 0, ...slides.splice(this.index, 1));
        this.change({ slides, index: to });
    }
    set(patch) { this.change({ slides: this.slides.map(s => s === this.slide ? { ...s, ...patch } : s) }); }
    setMeta(patch) { this.change({ meta: { ...this.meta, ...patch } }); }
    paint(w, h) {
        const colors = this.app.colors('deck'), screen = new Screen(w, h), deck = this.data();
        screen.clear({ bg: colors.desk });
        this.index = clamp(this.index, 0, this.slides.length - 1);
        const side = this.side = w >= 84 ? 25 : 0, notes = h >= 20 ? 5 : h >= 14 && this.focus === 'notes' ? 5 : 0;
        if (side) {
            const page = Math.max(1, Math.floor((h - 2) / 3));
            if (this.index !== this.seen)
                this.top = clamp(this.top, this.index - page + 1, this.index);
            this.seen = this.index;
            this.top = clamp(this.top, 0, Math.max(0, this.slides.length - page));
            this.page = page;
            for (let i = this.top; i < Math.min(this.slides.length, this.top + page); i++) {
                const y = 1 + (i - this.top) * 3, on = i === this.index, bg = on ? this.focus === 'slides' ? colors.accent : colors.raised : colors.desk;
                const slide = deck.slides[i], ink = on && this.focus === 'slides' ? colors.onAccent : on ? colors.head : colors.soft;
                screen.fill(1, y, side - 3, 2, ' ', { bg });
                screen.put(2, y, String(i + 1).padStart(2), { fg: on && this.focus === 'slides' ? colors.onAccent : colors.dim, bg });
                const title = titleOf(slide), rest = slide.body.blocks.filter(b => b.chars.length && b.type !== 'h');
                screen.put(5, y, strWidth(title) > side - 8 ? cut(title, side - 8) : title, { fg: ink, bg, at: on ? BOLD : 0 });
                const detail = rest.length ? textOf(rest[0]).split('\n')[0] : '';
                screen.put(5, y + 1, cut((rest[0]?.lang === 'chart' ? 'Chart' : rest[0]?.type === 'raw' ? 'Table' : detail) + ' ', side - 8), { fg: on && this.focus === 'slides' ? colors.onAccent : colors.dim, bg });
            }
            screen.put(2, h - 1, '+ New slide', { fg: colors.accent, bg: colors.desk });
        }
        // Keep the shape of a wide screen. Cells are about twice as tall as wide.
        const room = w - side - (side ? 2 : 0), high = h - notes - (h >= 16 ? 2 : 0);
        const sw = Math.max(20, Math.min(room, Math.floor(high * 3.6))), sh = Math.max(6, Math.min(high, Math.floor(sw / 3.2)));
        const x = side + Math.floor((room - sw) / 2), y = h >= 16 ? Math.max(1, Math.floor((h - notes - sh) / 2)) : 0;
        this.frame = { x, y, w: sw, h: sh };
        const { slide } = this, view = deck.slides[this.index];
        slide.pane ??= new Pane(this.app, slide.rich, (pw, active, ph) => layoutSlide(this.data(), this.view(slide), pw, ph, active));
        // The pane belongs to the text, so a changed layout needs a fresh closure.
        slide.pane.layout = (pw, active, ph) => layoutSlide(this.data(), this.view(this.slide), pw, ph, active);
        const active = this.focus === 'slide', lines = layoutSlide(deck, view, sw, sh, active ? slide.rich.caret.b : -1);
        this.over = lines.over;
        slideBackground(screen, deck, view, lines, x, y, sw, sh, this.index + 1);
        slide.pane.paint(screen, { x, y, w: sw, h: sh, colors: lines.colors, active, scrolling: false, found: this.found?.filter(f => f.slide === this.index), current: undefined });
        if (!view.body.blocks.some(b => b.chars.length) && !(active && slide.rich.caret.b))
            screen.put(x + Math.floor((sw - 16) / 2), y + Math.max(0, lines[0].y - (lines[0].y > 1 ? 2 : 0)), 'Type a title', { fg: slideThemes[this.meta.theme].dim, bg: slideThemes[this.meta.theme].paper });
        this.notes = undefined;
        if (notes) {
            const ny = h - notes, on = this.focus === 'notes';
            this.notes = { x: side + 2, y: ny + 1, w: w - side - 4, h: notes - 1 };
            screen.fill(side, ny, w - side, notes, ' ', { bg: colors.paper });
            screen.put(side + 2, ny, 'Speaker notes', { fg: on ? colors.accent : colors.dim, bg: colors.paper, at: on ? BOLD : 0 });
            slide.notesPane ??= new Pane(this.app, slide.notes, (nw, a) => flow(slide.notes.blocks, nw, { colors, active: a, Screen, gap: () => 0 }));
            slide.notesPane.paint(screen, { ...this.notes, colors, active: on });
            if (!on && !slide.notes.blocks.some(b => b.chars.length))
                screen.put(side + 2, ny + 1, cut('Click here for notes only you will see ', w - side - 4), { fg: colors.dim, bg: colors.paper });
        }
        return screen;
    }
    key(key) {
        const { name } = key;
        if (name === 'f5')
            return this.present(this.index);
        if (name === 'f3') {
            this.focus = this.focus === 'notes' ? 'slide' : 'notes';
            return true;
        }
        if (this.focus === 'slides') {
            if (key.ctrl)
                return false;
            if (key.shift && (name === 'up' || name === 'down')) {
                this.shift(name === 'up' ? -1 : 1);
                return true;
            }
            const to = { up: -1, left: -1, down: 1, right: 1, pageup: -5, pagedown: 5, home: -Infinity, end: Infinity }[name];
            if (to) {
                this.select(this.index + to);
                return true;
            }
            if (name === 'enter' || name === 'tab' || name === 'escape')
                this.focus = 'slide';
            else if (name === 'delete' || name === 'backspace')
                this.remove();
            else if (key.ch === 'n')
                this.add();
            else if (key.ch === 'd')
                this.duplicate();
            else
                return false;
            return true;
        }
        if (name === 'escape' && !this.rich.range) {
            this.focus = this.focus === 'notes' ? 'slide' : 'slides';
            return true;
        }
        const pane = this.focus === 'notes' ? this.slide.notesPane : this.slide.pane;
        if (!pane)
            return false;
        // Page keys move between slides, since a slide never scrolls.
        if (this.focus === 'slide' && (name === 'pageup' || name === 'pagedown')) {
            this.select(this.index + (name === 'pageup' ? -1 : 1));
            return true;
        }
        if (name === 'tab' && !['ul', 'ol', 'todo', 'code', 'raw'].includes(this.rich.block.type)) {
            this.focus = this.focus === 'slide' ? 'notes' : 'slides';
            return true;
        }
        return pane.key(key);
    }
    pointer(e) {
        const { col, row } = e, inside = a => a && col >= a.x && col < a.x + a.w && row >= a.y && row < a.y + a.h;
        if (e.action === 'wheel') {
            if (inside(this.notes))
                this.slide.notesPane.wheel(e.deltaRows);
            else
                this.select(this.index + e.deltaRows);
            return;
        }
        if (col < this.side) {
            if (row === this.app.bodyHeight - 1)
                return this.add();
            const at = this.top + Math.floor((row - 1) / 3);
            if (row > 0 && at < this.slides.length && at < this.top + this.page) {
                this.select(at);
                this.focus = 'slides';
            }
            return;
        }
        if (this.notes && row >= this.notes.y - 1) {
            this.focus = 'notes';
            this.slide.notesPane.click(col, Math.max(row, this.notes.y), e);
            return;
        }
        if (inside(this.frame)) {
            this.focus = 'slide';
            this.slide.pane.click(col, row, e);
        }
    }
    copy() {
        if (this.focus === 'slides')
            return { text: saveDeck({ ...this.data(), slides: [this.view(this.slide)] }), kind: 'slide', slide: this.view(this.slide) };
        return { text: this.rich.copy(), kind: 'markdown' };
    }
    cut() {
        const data = this.copy();
        if (this.focus === 'slides')
            this.remove();
        else
            this.rich.removeSelection();
        return data;
    }
    paste(data) {
        if (data.slide)
            return this.insert(data.slide);
        if (this.focus === 'slides')
            this.focus = 'slide';
        const item = data.chart ? block('code', chartSource(data.chart), { lang: 'chart' }) : data.rows ? block('raw', tableText(data.rows)) : undefined;
        if (!item || this.focus === 'notes')
            return this.rich.paste(data.text);
        this.place(item);
    }
    place(item) {
        this.focus = 'slide';
        const { rich } = this, { b } = rich.caret, empty = !rich.block.chars.length && rich.block.type !== 'h', blocks = [...rich.blocks];
        blocks.splice(empty ? b : b + 1, empty ? 1 : 0, item);
        // Leave the caret on the heading, so the picture shows instead of its source.
        const at = empty && b ? b - 1 : b;
        rich.commit(blocks, { b: at, o: blocks[at].chars.length });
    }
    search(query) {
        this.found = query ? this.slides.flatMap((s, slide) => s.rich.find(query).map(f => ({ ...f, slide }))) : undefined;
        this.at = Math.max(0, this.found?.findIndex(f => f.slide >= this.index) ?? 0) - 1;
        return this.step(1);
    }
    step(by) {
        const { found } = this;
        if (!found)
            return '';
        if (!found.length)
            return 'No matches';
        this.at = (this.at + by + found.length) % found.length;
        const f = found[this.at];
        this.index = f.slide;
        this.focus = 'slide';
        this.slide.rich.move({ b: f.b, o: f.o });
        return `${this.at + 1} of ${found.length}`;
    }
    endSearch() { this.found = undefined; }
    async chooseTheme() {
        const all = Object.keys(slideThemes), item = await this.app.pick({ title: 'Theme', items: all.map(id => ({ label: names[id], id })), selected: all.indexOf(this.meta.theme) });
        if (item && item.id !== this.meta.theme)
            this.setMeta({ theme: item.id });
    }
    async chooseLayout() {
        const item = await this.app.pick({ title: 'Slide layout', items: layouts.map(id => ({ label: layoutNames[id], id })), selected: layouts.indexOf(this.slide.layout) });
        if (item && item.id !== this.slide.layout)
            this.set({ layout: item.id });
    }
    split() {
        if (this.slide.rich.blocks.some(b => b.type === 'raw' && textOf(b) === '|||'))
            return this.app.say('This slide already has two columns');
        const { rich } = this.slide, { b } = rich.caret, blocks = [...rich.blocks];
        blocks.splice(b + 1, 0, block('raw', '|||'), block('p'));
        rich.commit(blocks, { b: b + 2, o: 0 });
        this.focus = 'slide';
    }
    tools() {
        return [
            { label: '▶ Present', accent: true, run: () => this.present(this.index) }, { label: '+ Slide', run: () => this.add() }, { gap: true },
            { label: 'Theme ▾', run: () => this.chooseTheme() }, { label: 'Layout ▾', run: () => this.chooseLayout() }, { gap: true },
            ...(this.focus === 'slides' ? [{ label: 'Move up', run: () => this.shift(-1) }, { label: 'Move down', run: () => this.shift(1) }, { label: 'Duplicate', run: () => this.duplicate() }, { label: 'Delete', run: () => this.remove() }]
                : textTools(this.app, this.rich)),
        ];
    }
    commands() {
        const { app } = this;
        return [
            { label: 'Present from this slide', key: 'F5', words: 'start show play', run: () => this.present(this.index) }, { label: 'Present from the start', words: 'show play', run: () => this.present(0) },
            { label: 'New slide', words: 'add', run: () => this.add() }, { label: 'Duplicate slide', run: () => this.duplicate() }, { label: 'Delete slide', words: 'remove', run: () => this.remove() },
            { label: 'Move slide up', words: 'earlier reorder', run: () => this.shift(-1) }, { label: 'Move slide down', words: 'later reorder', run: () => this.shift(1) },
            { label: 'Theme…', words: 'color design', run: () => this.chooseTheme() }, { label: 'Layout…', run: () => this.chooseLayout() }, { label: 'Two columns', words: 'split layout', run: () => this.split() },
            { label: `Reveal points one at a time: ${this.slide.build ? 'on' : 'off'}`, words: 'build animation bullets', run: () => this.set({ build: !this.slide.build }) },
            { label: 'Transition…', words: 'animation motion', run: async () => {
                    const item = await app.pick({ title: 'Transition', items: transitions.map(id => ({ label: motions[id], id })), selected: transitions.indexOf(this.meta.transition) });
                    if (item)
                        this.setMeta({ transition: item.id });
                } },
            { label: 'Deck title…', words: 'footer name', run: async () => {
                    const r = await app.ask({ title: 'Deck title', note: 'Shown at the foot of each slide.', fields: [{ id: 'title', label: 'Title', value: this.meta.title }] });
                    if (r)
                        this.setMeta({ title: r.title.trim() });
                } },
            { label: 'Speaker notes', key: 'F3', run: () => { this.focus = 'notes'; } },
            { label: 'Insert chart', words: 'graph', run: () => { this.place(block('code', 'type: column\nQ1, 12\nQ2, 18\nQ3, 15\nQ4, 24', { lang: 'chart' })); app.say('Click the chart to edit its numbers'); } },
            { label: 'Insert table', run: () => { this.place(block('raw', tableText([['Item', 'Value'], ['One', '1'], ['Two', '2']]))); app.say('Click the table to edit its text'); } },
            ...textCommands(app, this.rich),
        ];
    }
    status() {
        return `${this.over ? 'Too much for one slide   ' : ''}Slide ${this.index + 1} of ${this.slides.length}`;
    }
    async present(from) {
        this.index = await this.app.ui.push(present(this.data(), from, this.app));
        this.focus = 'slide';
        return true;
    }
}
/** The full-screen show. Resolves to the slide that was on screen last. */
export function present(deck, from, { now = () => Date.now() } = {}) {
    return ui => {
        let index = from, reveal = 0, frame, previous, revision = 0, notes = false, blank = false, typed = '', ended = false, shown = '';
        const started = now(), last = deck.slides.length - 1;
        const go = (to, all) => {
            ended = to > last;
            index = clamp(to, 0, last);
            reveal = all ? steps(deck.slides[index]) : 0;
            typed = '';
            blank = false;
        };
        const next = exit => {
            if (ended)
                return exit(index);
            if (reveal < steps(deck.slides[index]))
                reveal++;
            else
                go(index + 1);
        };
        const back = () => { if (ended) {
            ended = false;
            return;
        } if (reveal)
            reveal--;
        else if (index)
            go(index - 1, true); };
        return runView(ui, ({ cols, rows, exit }) => {
            const colors = slideThemes[deck.theme], panel = notes ? Math.min(8, Math.floor(rows / 3)) : 0, h = rows - panel;
            const id = [index, reveal, ended, blank, cols, h].join();
            if (id !== shown) {
                const old = frame;
                if (ended || blank) {
                    frame = new Screen(cols, h);
                    frame.clear({ bg: colors.onAccent === 0x1ffffff ? colors.head : colors.paper });
                    if (ended)
                        frame.center(Math.floor(h / 2), 'End of the presentation', { fg: colors.dim, bg: frame.get(0, 0).bg });
                }
                else
                    frame = renderSlide(deck, index, cols, h, reveal);
                // Only a change of slide moves. A revealed point simply appears.
                const moved = shown && shown.split(',')[0] !== String(index);
                previous = moved && deck.transition !== 'none' && old?.cols === cols && old.rows === h ? old : undefined;
                if (previous)
                    revision++;
                shown = id;
            }
            const slide = _jsx("surface", { id: "slide", frame: frame, ...(previous ? { outgoingFrame: previous } : {}), focusable: true, focusStyle: {}, describe: () => `Slide ${index + 1} of ${last + 1}. ${titleOf(deck.slides[index])}`, onPointer: e => { if (e.action === 'wheel')
                    e.deltaRows > 0 ? next(exit) : back();
                else if (e.col < cols / 4)
                    back();
                else
                    next(exit); } });
            const seconds = Math.floor((now() - started) / 1000), clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            const text = deck.slides[index].notes.blocks.map(textOf).join('\n').trim() || 'No notes for this slide';
            return _jsxs("column", { w: cols, h: rows, bg: colors.paper, children: [previous ? _jsx(Timeline, { spec: { id: 'show', tracks: [{ target: 'slide', transition: deck.transition, durationMs: 360 }] }, revision: revision, children: slide }) : slide, panel > 0 && _jsxs("column", { h: panel, bg: colors.code, children: [_jsx("text", { h: 1, fg: colors.dim, overflow: "clip", children: `  Notes   ${index + 1} of ${last + 1}   ${clock}`.padEnd(cols) }), _jsx("surface", { frame: noteFrame(text, cols, panel - 1, colors) })] })] });
        }, { pointer: true, tickMs: 1000, onKey({ key }, { exit }) {
                const { name, ch } = key;
                if (name === 'escape' || ch === 'q')
                    return exit(index);
                if (/^\d$/.test(ch ?? '')) {
                    typed = (typed + ch).slice(-3);
                    return;
                }
                if (name === 'enter' && typed)
                    return go(clamp(Number(typed) - 1, 0, last));
                if (blank) {
                    blank = false;
                    return;
                }
                if (['right', 'down', 'pagedown', 'enter'].includes(name) || ch === ' ' || ch === 'n')
                    next(exit);
                else if (['left', 'up', 'pageup', 'backspace'].includes(name) || ch === 'p')
                    back();
                else if (name === 'home')
                    go(0);
                else if (name === 'end')
                    go(last);
                else if (ch === 's')
                    notes = !notes;
                else if (ch === 'b' || ch === '.')
                    blank = true;
            } });
    };
}
function noteFrame(text, w, h, colors) {
    const screen = new Screen(w, Math.max(1, h)), shades = { ...colors, paper: colors.code };
    screen.clear({ bg: colors.code });
    const lines = flow(text.split('\n').map(line => block('p', line)), w - 4, { colors: shades, Screen, gap: () => 0 });
    for (const line of lines)
        if (line.y < h)
            screen.put(2, line.y, line.block.chars.slice(line.from, line.to).join(''), { fg: colors.ink, bg: colors.code });
    return screen;
}
