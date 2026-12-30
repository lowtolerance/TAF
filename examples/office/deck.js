// Generated from office/deck.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
// Deck: presentations with live slides, speaker notes and a full-screen show.
import { Meter, Timeline, draw, runView } from '@lowtolerance/taf';
import { strWidth, truncate } from '@lowtolerance/taf/term/width';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { block, textOf } from './markdown.js';
import { cut, flow } from './flow.js';
import { chartSource } from './charts.js';
import { Pane, textCommands, textTools } from './pane.js';
import { Rich } from './rich.js';
import { fromDocument, isBreak, layoutOf, layoutSlide, layouts, loadDeck, renderSlide, saveDeck, slideBackground, steps, titleOf, transitions } from './slides.js';
import { slideThemes } from './theme.js';
import { tableText } from './write.js';
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const names = { midnight: 'Midnight', paper: 'Paper', signal: 'Signal', forest: 'Forest', mono: 'Mono' };
const layoutNames = { auto: 'Automatic', title: 'Title', content: 'Heading and content', center: 'Centered' };
const motions = { wipe: 'Wipe', slide: 'Slide', wipeDown: 'Wipe down', slideDown: 'Slide down', none: 'None' };
const sorterLayouts = { title: 'Title', content: 'Content', center: 'Centered' };
function details(slide) {
    const count = steps(slide);
    return [count ? count + ' step' + (count === 1 ? '' : 's') : '', slide.notes.blocks.some(b => b.chars.length) ? 'Notes' : ''].filter(Boolean).join('  ');
}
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
    get sorting() { return this.focus === 'sorter'; }
    get selectingSlides() { return this.sorting || this.focus === 'slides'; }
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
        if (this.log.length > 600)
            this.log.shift();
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
    toggleSorter() { this.focus = this.sorting ? 'slide' : 'sorter'; }
    async chooseSlide() {
        const items = this.slides.map((s, index) => {
            const slide = this.view(s);
            return { index, label: (index + 1) + '. ' + truncate(titleOf(slide), 120), detail: details(slide) };
        });
        const item = await this.app.pick({ title: 'Go to slide', placeholder: 'Slide number or title', items, selected: this.index });
        if (item) {
            this.select(item.index);
            this.focus = 'slide';
        }
        return true;
    }
    paintSorter(screen, c) {
        const { cols: w, rows: h } = screen, total = this.slides.length, list = w < 66 || h < 11;
        const capacity = Math.min(Math.floor((w - 1) / 32), 6);
        const rows = list ? h - 2 : Math.min(Math.ceil(total / capacity), Math.floor((h - 1) / 10), 6);
        const cols = list ? 1 : Math.min(capacity, Math.ceil(total / rows));
        const width = list ? w - 2 : Math.min(70, Math.floor((w - 1) / cols) - 1);
        const height = list ? 1 : Math.min(Math.floor(width / 3.2) + 2, Math.floor((h - 1) / rows) - 1);
        const start = Math.floor((w - cols * (width + 1) + 1) / 2);
        // Retain only the visible previews. A resize, theme or body edit replaces
        // a cached frame. Moving a slide carries its preview along with it.
        const previous = this.sorter, cards = [], { encoding } = this.app;
        const row = Math.floor(this.index / cols);
        const top = clamp(previous?.top ?? 0, Math.max(0, row - rows + 1), Math.min(row, Math.ceil(total / cols) - rows));
        const first = top * cols, end = Math.min(total, first + cols * rows);
        const label = 'Slide sorter  ' + (first + 1) + '-' + end + ' of ' + total;
        screen.put(start, 0, label, { fg: c.accent, bg: c.desk, at: BOLD });
        const hints = ['Shift+arrows move   D duplicate   Del delete   G jump   Enter edit', 'Shift+arrows move   G jump   Enter edit', 'G jump  Enter edit', 'Enter edit'];
        const hint = hints.find(text => text.length + label.length + 2 <= w - 2 * start);
        if (hint)
            screen.put(w - start - hint.length, 0, hint, { fg: c.soft, bg: c.desk });
        for (let i = first; i < end; i++) {
            const item = this.slides[i], slide = this.view(item), selected = this.index === i;
            const x = start + (i % cols) * (width + 1), y = 2 + Math.floor((i - first) / cols) * (height + Number(!list));
            const bg = selected ? c.accent : c.raised, fg = selected ? c.onAccent : c.head;
            const tag = (selected ? '> ' : '  ') + String(i + 1).padStart(2, '0') + '  ';
            const caption = list ? titleOf(slide) : slide.body.blocks.some(isBreak) ? 'Two columns' : sorterLayouts[layoutOf(slide)];
            const meta = details(slide);
            screen.fill(x, y, width, 1, ' ', { bg });
            screen.put(x, y, tag + truncate(caption, width - tag.length - meta.length - 2), { fg, bg, at: BOLD });
            screen.put(x + width - 1 - meta.length, y, meta, { fg: selected ? fg : c.soft, bg });
            const card = { x, y, w: width, h: height, index: i, item, blocks: item.rich.blocks };
            if (!list) {
                const cached = previous?.theme === this.meta.theme && previous.encoding === encoding &&
                    previous.cards.find(t => t.item === item && t.w === width && t.h === height && t.blocks === card.blocks);
                card.frame = cached?.frame ?? renderSlide({ ...this.meta, slides: [slide] }, 0, width, height - 1, Infinity, { preview: true, encoding });
                draw(screen, _jsx("surface", { frame: card.frame }), { x, y: y + 1, w: width, h: height - 1 });
            }
            cards.push(card);
        }
        this.sorter = { cards, cols, rows, top, theme: this.meta.theme, encoding };
        return screen;
    }
    paint(w, h) {
        const colors = this.app.colors('deck'), screen = new Screen(w, h);
        screen.clear({ bg: colors.desk });
        this.index = clamp(this.index, 0, this.slides.length - 1);
        this.notes = this.frame = undefined;
        this.over = false;
        if (this.sorting)
            return this.paintSorter(screen, colors);
        this.sorter = undefined;
        const side = this.side = w >= 84 ? 25 : 0, notes = h >= 20 || this.focus === 'notes' ? 5 : 0;
        if (this.focus === 'notes' && h < 14) {
            this.side = 0;
            this.paintNotes(screen, colors, 0, h);
            return screen;
        }
        const deck = this.data();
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
        const active = this.focus === 'slide', lines = layoutSlide(deck, view, sw, sh, active ? slide.rich.caret.b : -1, { encoding: this.app.encoding });
        slide.pane ??= new Pane(this.app, slide.rich);
        // The background, caret and hit targets all use this frame's layout.
        slide.pane.layout = () => lines;
        this.over = lines.over;
        slideBackground(screen, deck, view, lines, x, y, sw, sh, this.index + 1);
        slide.pane.paint(screen, { x, y, w: sw, h: sh, colors: lines.colors, active, scrolling: false, found: this.found?.filter(f => f.slide === this.index), current: undefined });
        if (!view.body.blocks.some(b => b.chars.length) && !(active && slide.rich.caret.b))
            screen.put(x + Math.floor((sw - 16) / 2), y + Math.max(0, lines[0].y - (lines[0].y > 1 ? 2 : 0)), 'Type a title', { fg: slideThemes[this.meta.theme].dim, bg: slideThemes[this.meta.theme].paper });
        if (notes)
            this.paintNotes(screen, colors, side, notes);
        return screen;
    }
    paintNotes(screen, colors, side, notes) {
        const { slide } = this, ny = screen.rows - notes, on = this.focus === 'notes', width = screen.cols - side;
        this.notes = { x: side + 2, y: ny + 1, w: width - 4, h: notes - 1 };
        screen.fill(side, ny, width, notes, ' ', { bg: colors.paper });
        const label = ny ? 'Speaker notes' : 'Speaker notes    F3 to return';
        screen.put(side + 2, ny, label, { fg: on ? colors.accent : colors.dim, bg: colors.paper, at: on ? BOLD : 0 });
        slide.notesPane ??= new Pane(this.app, slide.notes);
        slide.notesPane.layout = (nw, a) => flow(slide.notes.blocks, nw, { colors, active: a, encoding: this.app.encoding, Screen, gap: () => 0 });
        slide.notesPane.paint(screen, { ...this.notes, colors, active: on });
        if (!on && !slide.notes.blocks.some(b => b.chars.length))
            screen.put(side + 2, ny + 1, truncate('Click or press F3 to add notes', width - 4), { fg: colors.dim, bg: colors.paper });
    }
    key(key) {
        const { name } = key;
        if (name === 'f5')
            return this.present(this.index);
        if (name === 'f4') {
            this.toggleSorter();
            return true;
        }
        if (name === 'f3') {
            this.focus = this.focus === 'notes' ? 'slide' : 'notes';
            return true;
        }
        if (this.selectingSlides) {
            if (key.ctrl || key.alt)
                return false;
            const { cols, rows } = this.sorter ?? { cols: 1, rows: 5 };
            const by = { up: -cols, left: -1, down: cols, right: 1, pageup: -cols * rows, pagedown: cols * rows, home: -Infinity, end: Infinity }[name];
            if (by) {
                const to = clamp(this.index + by, 0, this.slides.length - 1);
                if (key.shift && ['up', 'down', 'left', 'right'].includes(name)) {
                    if (to !== this.index)
                        this.shift(to - this.index);
                }
                else
                    this.select(to);
                return true;
            }
            if (name === 'enter' || name === 'tab' || name === 'escape')
                this.focus = 'slide';
            else if (name === 'delete' || name === 'backspace')
                this.remove();
            else if (key.ch === 'g')
                return this.chooseSlide();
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
        if (e.action !== 'click')
            return;
        if (this.sorting) {
            const hit = this.sorter?.cards.find(inside);
            if (!hit || hit.item !== this.slides[hit.index])
                return;
            if (hit.index === this.index)
                this.focus = 'slide';
            else
                this.select(hit.index);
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
        if (this.selectingSlides)
            return { text: saveDeck({ ...this.meta, slides: [this.view(this.slide)] }), kind: 'slide', slide: this.view(this.slide) };
        return { text: this.rich.copy(), kind: 'markdown' };
    }
    cut() {
        const data = this.copy();
        if (this.selectingSlides)
            this.remove();
        else
            this.rich.removeSelection();
        return data;
    }
    paste(data) {
        if (data.slide)
            return this.insert(data.slide);
        if (this.selectingSlides)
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
        const classic = this.app.encoding === 'cp437', arrow = classic ? ' v' : ' ▾';
        const actions = [{ label: this.sorting ? 'Earlier' : 'Move up', run: () => this.shift(-1) }, { label: this.sorting ? 'Later' : 'Move down', run: () => this.shift(1) }, { label: 'Duplicate', run: () => this.duplicate() }, { label: 'Delete', run: () => this.remove() }];
        const design = [{ label: 'Theme' + arrow, run: () => this.chooseTheme() }, { label: 'Layout' + arrow, run: () => this.chooseLayout() }];
        return [
            { label: classic ? '> Present' : '▶ Present', accent: true, run: () => this.present(this.index) },
            { label: 'Sorter', on: this.sorting, run: () => this.toggleSorter() },
            { label: '+ Slide', run: () => this.add() }, { gap: true },
            ...(this.sorting ? [{ label: 'Go to', run: () => this.chooseSlide() }, ...actions, { gap: true }, ...design] : [...design, { gap: true }, ...(this.selectingSlides ? actions : textTools(this.app, this.rich))]),
        ];
    }
    commands() {
        const { app } = this;
        return [
            { label: 'Present from this slide', key: 'F5', words: 'start show play', run: () => this.present(this.index) }, { label: 'Present from the start', words: 'show play', run: () => this.present(0) },
            { label: this.sorting ? 'Close slide sorter' : 'Slide sorter', key: 'F4', words: 'overview thumbnails browse arrange reorder edit', run: () => this.toggleSorter() },
            { label: 'Go to slide…', key: this.sorting ? 'G' : undefined, words: 'jump title number', run: () => this.chooseSlide() },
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
            ...(this.sorting ? [] : textCommands(app, this.rich)),
        ];
    }
    status() {
        return `${this.sorting ? 'Sorter   ' : this.over ? 'Too much for one slide   ' : ''}Slide ${this.index + 1} of ${this.slides.length}`;
    }
    describe() {
        const slide = this.view(this.slide);
        const action = this.sorting ? 'Arrows select. Shift and arrows move. Enter edits.' : this.focus === 'notes' ? 'Speaker notes. F3 to return.' : 'F4 slide sorter. F5 present.';
        return [this.status(), truncate(titleOf(slide), 100), details(slide), action].filter(Boolean).join('. ');
    }
    async present(from) {
        const { sorting } = this;
        this.index = await this.app.ui.push(present(this.data(), from, this.app));
        this.focus = sorting ? 'sorter' : 'slide';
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
        return runView(ui, ({ cols, rows, exit, encoding, motion }) => {
            const colors = slideThemes[deck.theme], panel = notes && !blank ? Math.min(8, Math.floor(rows / 3)) : 0, h = rows - panel;
            const id = [index, reveal, ended, blank, cols, h].join();
            if (id !== shown) {
                const old = frame;
                if (ended || blank) {
                    frame = new Screen(cols, h);
                    frame.clear({ bg: colors.onAccent === 0x1ffffff ? colors.head : colors.paper });
                    if (ended && !blank)
                        frame.center(Math.floor(h / 2), 'End of the presentation', { fg: colors.dim, bg: frame.get(0, 0).bg });
                }
                else
                    frame = renderSlide(deck, index, cols, h, reveal, { encoding });
                // Only a change of slide moves. A revealed point simply appears.
                const moved = shown && shown.split(',')[0] !== String(index);
                previous = moved && motion.mode === 'full' && deck.transition !== 'none' && old?.cols === cols && old.rows === h ? old : undefined;
                if (previous)
                    revision++;
                shown = id;
            }
            const slide = _jsx("surface", { id: "slide", frame: frame, ...(previous ? { outgoingFrame: previous } : {}), focusable: true, focusStyle: {}, describe: () => blank ? 'Blank screen' : ended ? 'End of the presentation' : `Slide ${index + 1} of ${last + 1}. ${titleOf(deck.slides[index])}`, onPointer: e => { if (e.action === 'wheel')
                    e.deltaRows > 0 ? next(exit) : back();
                else if (e.col < cols / 4)
                    back();
                else
                    next(exit); } });
            const seconds = Math.floor((now() - started) / 1000), clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            const text = panel && deck.slides[index].notes.blocks.map(textOf).join('\n').trim() || 'No notes for this slide';
            const nextTitle = panel && cols >= 72 && index < last ? 'Next  ' + titleOf(deck.slides[index + 1]) : '';
            return _jsxs("column", { w: cols, h: rows, bg: colors.paper, children: [previous ? _jsx(Timeline, { spec: { id: 'show', tracks: [{ target: 'slide', transition: deck.transition, durationMs: 360 }] }, revision: revision, children: slide }) : slide, panel > 0 && _jsxs("column", { h: panel, bg: colors.code, children: [_jsxs("row", { h: 1, children: [_jsx("text", { fg: colors.soft, overflow: "clip", children: `  Notes   ${index + 1} of ${last + 1}   ${clock}  ` }), cols >= 44 && _jsx(Meter, { w: 12, value: index + 1, max: last + 1, fg: colors.accent, bg: colors.code, accessibleLabel: "Slide" }), nextTitle && _jsx("text", { fg: colors.soft, grow: 1, overflow: "ellipsis", children: '   ' + nextTitle })] }), panel > 1 && _jsx("surface", { frame: noteFrame(text, cols, panel - 1, colors) })] })] });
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
