// Generated from office/app.jsx with npm run build:jsx.
import { jsxs as _jsxs, jsx as _jsx } from "@lowtolerance/taf/jsx-runtime";
// TAF Office: Write, Grid, Deck and Base in one window.
import { runView } from '@lowtolerance/taf';
import { BOLD, ITALIC, Screen } from '@lowtolerance/taf/term/screen';
import { strWidth } from '@lowtolerance/taf/term/width';
import { canonicalPath } from '@lowtolerance/taf/ui/routes';
import { ask, choose, pick } from './dialogs.js';
import { bigTextWidth, putBigText } from './bigtext.js';
import { cut } from './flow.js';
import { Base } from './base.js';
import { Deck } from './deck.js';
import { Grid } from './grid.js';
import { Write } from './write.js';
import { samples } from './samples.js';
import { kinds, themeFor } from './theme.js';
export const minimum = { cols: 44, rows: 12 };
const about = {
    write: { name: 'Write', what: 'Documents', ends: /\.(md|markdown|mdown|txt|text)$/i, end: '.md', make: Write, help: 'Use .md for formatting or .txt for plain text' },
    grid: { name: 'Grid', what: 'Spreadsheets', ends: /\.(grid|csv|tsv)$/i, end: '.grid', make: Grid, help: 'Use .grid to keep everything, or .csv for values only' },
    deck: { name: 'Deck', what: 'Presentations', ends: /\.deck$/i, end: '.deck', make: Deck, help: 'Use .deck' },
    base: { name: 'Base', what: 'Databases', ends: /\.(db|sqlite3?|db3)$/i, end: '.db', make: Base, help: 'Use .db or .sqlite' },
};
const kindOf = name => kinds.find(kind => about[kind].ends.test(name));
const fit = (text, width) => strWidth(text) > width ? cut(text, width) : text;
const baseName = path => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
const ago = (time, now) => {
    const m = Math.floor((now - time) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 43200 ? `${Math.floor(m / 1440)} d ago` : new Date(time).toISOString().slice(0, 10);
};
/**
 * The host may grant `files` (see files.js), `open` (paths to open first) and
 * `clipboard(text)`. Without `files`, documents live only in this session.
 */
export default async function office(ui) {
    const { files, open: requested = [], clipboard, clock } = ui.services ?? {};
    const memory = new Map(), docs = [], app = { ui, clock, prefs: files?.prefs() ?? {}, marking: false, bodyHeight: 20 };
    let doc, message, bad = false, finding, clip, last = {}, finished = false, view;
    let home = { row: 0, col: 0, top: 0, folder: files?.cwd };
    const mode = () => app.prefs.mode === 'day' ? 'day' : 'night';
    app.colors = kind => themeFor(mode(), kind);
    app.say = (text, error = false) => { message = text; bad = error; };
    app.ask = options => ask(ui, app.colors(doc?.kind ?? 'write'), options);
    app.pick = options => pick(ui, app.colors(doc?.kind ?? 'write'), options);
    app.choose = options => choose(ui, app.colors(doc?.kind ?? 'write'), options);
    app.setPref = (name, value) => {
        app.prefs = { ...app.prefs, [name]: value };
        try {
            files?.savePrefs(app.prefs);
        }
        catch {
            app.say('That setting lasts until you close Office');
        }
    };
    app.copy = data => { clip = data; if (data.text)
        clipboard?.(data.text); };
    const attempt = async (fn) => { try {
        return await fn();
    }
    catch (error) {
        app.say(error.message, true);
    } };
    function show(next) {
        doc = next;
        app.marking = false;
        finding = undefined;
    }
    async function add(next) {
        if (next.start)
            await next.start();
        docs.push(next);
        show(next);
        return next;
    }
    const untitled = kind => {
        let name = 'Untitled' + about[kind].end;
        for (let n = 2; docs.some(d => d.name === name); n++)
            name = `Untitled ${n}${about[kind].end}`;
        return name;
    };
    async function create(kind) {
        // A database is a file from the start, so it needs a name first.
        if (kind === 'base' && files)
            return newBase();
        return add(new about[kind].make(app, { name: untitled(kind) }));
    }
    async function newBase() {
        const r = await app.ask({ title: 'New database', action: 'Create', fields: [{ id: 'name', label: 'File name', value: 'Untitled.db' }], check: ({ name }) => {
                const path = files.resolve(name.trim());
                return !name.trim() || !about.base.ends.test(name.trim()) ? about.base.help : files.exists(path) ? 'That file already exists' : undefined;
            } });
        if (!r)
            return;
        const path = files.resolve(r.name.trim());
        return attempt(() => add(new Base(app, { name: baseName(path), path, create: true })));
    }
    async function open(path, linked = false) {
        const known = docs.find(d => d.path === path);
        if (known)
            return show(known);
        await attempt(async () => {
            const name = baseName(path), kind = kindOf(name) ?? 'write';
            if (!files.exists(path)) {
                if (linked)
                    return;
                if (kind === 'base')
                    return add(new Base(app, { name, path, create: true }));
                const fresh = await add(new about[kind].make(app, { name, path }));
                app.say('New file. Ctrl+S saves it.');
                return fresh;
            }
            if (kind === 'base')
                return add(new Base(app, { name, path }));
            const next = await add(new about[kind].make(app, { name, path, text: files.read(path) }));
            if (next.lossy)
                app.say(next.tabs ? 'Tabs are shown as four spaces. Saving will replace them.' : 'Control characters in this file are hidden. Saving will remove them.');
            return next;
        });
    }
    async function openDialog() {
        if (!files)
            return app.say('This preview cannot reach your files. Run npm run office in a terminal.');
        for (let folder = home.folder;;) {
            const parent = files.parent(folder), list = [];
            try {
                for (const f of files.list(folder))
                    list.push({ label: f.folder ? f.name + '/' : f.name, detail: f.folder ? 'folder' : about[f.kind].name, path: f.path, folder: f.folder });
            }
            catch (error) {
                app.say(error.message, true);
            }
            if (parent !== folder)
                list.push({ label: '../', detail: 'up one folder', path: parent, folder: true });
            const item = await app.pick({ title: `Open from ${files.label(folder) || folder}`, items: list, placeholder: 'Search, or type a path', free: text => ({ label: `Open ${text}`, typed: text }) });
            if (!item)
                return;
            if (item.folder) {
                folder = item.path;
                continue;
            }
            if (item.path)
                return open(item.path);
            const path = files.resolve(item.typed);
            if (!files.exists(path) && !kindOf(path))
                return app.say(`There is no file called ${item.typed}`);
            return open(path);
        }
    }
    async function store(target, path) {
        const text = target.serialize();
        if (files)
            files.write(path, text);
        else
            memory.set(path, text);
        target.markSaved();
        app.say(files ? `Saved ${files.label(path)}` : 'Kept until this preview closes. Run npm run office to save real files.');
        return true;
    }
    async function save(target = doc) {
        if (!target)
            return false;
        if (target.finish)
            await target.finish();
        if (target.kind === 'base') {
            app.say(target.path ? 'Every change is already saved' : 'This sample is temporary. Use “Save a copy as…” to keep it.');
            return true;
        }
        if (!target.path)
            return saveAs(target);
        return attempt(async () => {
            if (files?.changed(target.path)) {
                const answer = await app.choose({ title: 'Changed by another program', message: `${target.name} has changed on disk since you opened it.\nSaving replaces that version with yours.`, answers: [{ label: 'Cancel', value: 'no' }, { label: 'Save a copy', value: 'copy' }, { label: 'Replace', value: 'yes' }] });
                if (answer === 'copy')
                    return saveAs(target);
                if (answer !== 'yes')
                    return false;
            }
            const lost = target.loses?.();
            if (lost && target.accepted !== lost) {
                const answer = await app.choose({ title: 'Save as CSV?', message: `A CSV file cannot keep ${lost}.\nA .grid workbook keeps everything.`, answers: [{ label: 'Save as .grid', value: 'grid' }, { label: 'CSV anyway', value: 'csv' }, { label: 'Cancel', value: 'no' }] });
                if (answer === 'grid')
                    return saveAs(target, target.name.replace(/\.[^.]*$/, '.grid'));
                if (answer !== 'csv')
                    return false;
                target.accepted = lost;
            }
            return store(target, target.path);
        });
    }
    async function saveAs(target = doc, suggested) {
        if (!target)
            return false;
        if (target.finish)
            await target.finish();
        const { ends, help, end } = about[target.kind], folder = target.path && files ? files.label(files.parent(target.path)) : '';
        const value = suggested ? (folder && folder !== '' ? folder + '/' : '') + suggested : target.path && files ? files.label(target.path) : target.name;
        const place = name => { const full = /\.[^./\\]+$/.test(name.trim()) ? name.trim() : name.trim() + end; return files ? files.resolve(full) : full; };
        const r = await app.ask({ title: target.kind === 'base' ? 'Save a copy' : 'Save as', action: 'Save', note: help, fields: [{ id: 'name', label: 'File name', value }],
            check: ({ name }) => !name.trim() ? 'Give the file a name' : ends.test(place(name)) ? undefined : help });
        if (!r)
            return false;
        const path = place(r.name);
        return attempt(async () => {
            if (docs.some(d => d !== target && d.path === path))
                throw Error('That file is open in another tab');
            if (path !== target.path && files?.exists(path)) {
                if (target.kind === 'base')
                    throw Error('That file already exists. Choose a new name.');
                const answer = await app.choose({ title: 'Replace file?', message: `${baseName(path)} already exists.`, answers: [{ label: 'Cancel', value: 'no' }, { label: 'Replace', value: 'yes' }] });
                if (answer !== 'yes')
                    return false;
            }
            if (target.kind === 'base') {
                if (!files)
                    throw Error('This preview has nowhere to save');
                await target.saveCopy(path);
                const { name } = target, copy = new Base(app, { name: baseName(path), path });
                await copy.start();
                docs[docs.indexOf(target)] = copy;
                await target.close();
                show(copy);
                app.say(`Saved ${files.label(path)}. You are now working in ${copy.name}, not ${name}.`);
                return true;
            }
            // Switching between .md and .txt keeps the Markdown source as the text.
            if (target.kind === 'write') {
                const { plain } = target, text = target.serialize();
                Object.assign(target, { name: baseName(path), path });
                if (target.plain !== plain)
                    target.load(text);
            }
            else
                Object.assign(target, { name: baseName(path), path });
            const lost = target.loses?.();
            if (lost)
                return save(target);
            return store(target, path);
        });
    }
    async function close(target = doc) {
        if (!target)
            return true;
        if (target.finish)
            await target.finish();
        if (target.dirty) {
            const answer = await app.choose({ title: 'Save changes?', message: `${target.name} has changes you have not saved.`, answers: [{ label: 'Save', value: 'save' }, { label: 'Don’t save', value: 'drop' }, { label: 'Cancel', value: 'no' }] });
            if (!answer || answer === 'no' || (answer === 'save' && !(await save(target))))
                return false;
        }
        const at = docs.indexOf(target);
        docs.splice(at, 1);
        await target.close?.();
        if (doc === target)
            show(docs[Math.min(at, docs.length - 1)]);
        return true;
    }
    async function quit() {
        for (const target of [...docs]) {
            if (target.dirty)
                show(target);
            if (!(await close(target)))
                return;
        }
        finished = true;
        view.exit();
    }
    app.toSlides = source => attempt(() => add(new Deck(app, { name: untitled('deck'), document: { blocks: source.rich.blocks, links: [...source.rich.links] } })));
    app.toGrid = async (source) => attempt(async () => {
        const data = await source.data();
        if (!data)
            return app.say('Open a table first');
        const next = await add(new Grid(app, { name: untitled('grid') }));
        next.paste({ text: '', rows: [data.columns.map(c => c.name), ...data.rows.map(row => row.map(Base.text))] });
        next.move(0, 0);
        next.format({});
        next.cur = { c: data.columns.length - 1, r: 0 };
        next.style('b');
        next.move(0, 0);
        next.book.change([], { meta: { freeze: { r: 1, c: 0 } } });
        app.say(`Copied ${data.rows.length.toLocaleString('en')} records. Changes here do not touch the database.`);
    });
    app.importCsv = async (target) => {
        if (!files)
            return app.say('This preview cannot reach your files. Run npm run office in a terminal.');
        const list = files.list().filter(f => /\.(csv|tsv)$/i.test(f.name));
        const item = await app.pick({ title: 'Import CSV', items: list.map(f => ({ label: f.name, path: f.path })), placeholder: 'Search, or type a path', empty: 'No CSV files in this folder', free: text => ({ label: `Import ${text}`, path: files.resolve(text) }) });
        if (item)
            await attempt(async () => target.importText(files.read(item.path), baseName(item.path)));
    };
    app.startFind = () => { finding = { text: '', info: '' }; };
    const next = by => { if (docs.length > 1)
        show(docs[(docs.indexOf(doc) + by + docs.length) % docs.length]); };
    const undo = async () => { if (doc && !(await doc.undo()))
        app.say('Nothing to undo'); };
    const redo = async () => { if (doc && !(await doc.redo()))
        app.say('Nothing to redo'); };
    const copy = async (cutting) => {
        if (!doc)
            return;
        const data = await (cutting ? doc.cut() : doc.copy());
        if (!data?.text && !data?.rows && !data?.chart && !data?.slide)
            return app.say('Select something first');
        app.copy(data);
        app.say(cutting ? 'Cut' : 'Copied');
    };
    const paste = async () => {
        if (!doc)
            return;
        if (!clip)
            return app.say('Nothing copied yet. Your terminal’s own paste also works here.');
        if (await doc.paste(clip) === 'moved')
            clip = undefined;
    };
    function commands() {
        return [
            ...(doc ? doc.commands() : []),
            ...(doc ? [{ label: 'Find…', key: 'Ctrl+F', words: 'search filter', run: () => app.startFind() }, { label: 'Undo', key: 'Ctrl+Z', run: undo }, { label: 'Redo', key: 'Ctrl+Y', run: redo },
                { label: 'Cut', key: 'Ctrl+X', run: () => copy(true) }, { label: 'Copy', key: 'Ctrl+C', run: () => copy(false) }, { label: 'Paste', key: 'Ctrl+V', run: paste },
                ...(doc.rich ? [{ label: 'Select all', key: 'Ctrl+A', run: () => doc.rich.selectAll() }] : []),
                { label: 'Save', key: 'Ctrl+S', run: () => save() }, { label: doc.kind === 'base' ? 'Save a copy as…' : 'Save as…', words: 'export rename', run: () => saveAs() }, { label: 'Close', key: 'Ctrl+W', words: 'tab', run: () => close() }] : []),
            ...kinds.map(kind => ({ label: `New ${about[kind].what.toLowerCase().replace(/s$/, '')}`, words: `create ${about[kind].name} file`, run: () => create(kind) })),
            { label: 'Open…', key: 'Ctrl+O', words: 'file load', run: openDialog }, { label: 'Home', words: 'start recent samples', run: () => show(undefined) },
            ...(docs.length > 1 ? docs.filter(d => d !== doc).map(d => ({ label: `Go to ${d.name}`, words: 'switch tab', run: () => show(d) })) : []),
            { label: mode() === 'day' ? 'Dark mode' : 'Light mode', words: 'theme night day appearance', run: () => app.setPref('mode', mode() === 'day' ? 'night' : 'day') },
            ...(doc ? [{ label: `${app.marking ? 'Stop' : 'Start'} selecting with the arrows`, key: 'F8', words: 'mark extend shift', run: () => { app.marking = !app.marking; } }] : []),
            { label: 'Quit', key: 'Ctrl+Q', words: 'exit leave', run: quit },
        ];
    }
    async function palette() {
        const item = await app.pick({ title: doc ? `${about[doc.kind].name} commands` : 'Commands', items: commands(), placeholder: 'What do you want to do?' });
        await item?.run();
    }
    // The start page: four new documents, then files and samples.
    function entries() {
        const list = [];
        if (files) {
            try {
                for (const f of files.list(home.folder))
                    if (!f.folder)
                        list.push({ label: f.name, kind: f.kind, detail: ago(f.time, Date.now()), run: () => open(f.path) });
            }
            catch (error) {
                app.say(error.message, true);
            }
            list.push({ label: 'Open another file…', detail: 'Ctrl+O', run: openDialog });
        }
        for (const s of samples)
            list.push({ label: s.name, kind: s.kind, detail: s.detail, sample: true, run: async () => {
                    const known = docs.find(d => d.sample === s);
                    if (known)
                        return show(known);
                    const { setup, text } = s, fresh = await attempt(() => add(new about[s.kind].make(app, { name: s.name, text, setup })));
                    if (fresh)
                        fresh.sample = s;
                } });
        return list;
    }
    function paintHome(w, h) {
        const c = app.colors('write'), screen = new Screen(w, h), columns = w >= 80 ? 4 : 2, card = Math.floor((Math.min(w - 4, 94) - (columns - 1) * 2) / columns), width = card * columns + (columns - 1) * 2, x = Math.floor((w - width) / 2);
        screen.clear({ bg: c.desk });
        let y = h >= 30 ? 3 : 1;
        if (h >= 24 && width >= bigTextWidth('TAF Office')) {
            const end = putBigText(screen, x, y, 'TAF ', c.dim, c.desk);
            putBigText(screen, end, y, 'Office', c.head, c.desk);
            y += 5;
        }
        else {
            screen.put(x, y, 'TAF Office', { fg: c.head, bg: c.desk, at: BOLD });
            y += 2;
        }
        const high = h >= 24 ? 4 : 2;
        home.cards = [];
        home.columns = columns;
        kinds.forEach((kind, i) => {
            const cx = x + (i % columns) * (card + 2), cy = y + Math.floor(i / columns) * (high + 1), on = home.row === 0 && home.col === i, color = c[kind];
            screen.fill(cx, cy, card, high, ' ', { bg: on ? color : c.raised });
            if (!on)
                for (let r = 0; r < high; r++)
                    screen.set(cx, cy + r, '▌', color, c.raised);
            const ink = on ? c.onAccent : c.head, soft = on ? c.onAccent : c.soft, top = high > 2 ? 1 : 0;
            screen.put(cx + 3, cy + top, about[kind].name, { fg: ink, bg: on ? color : c.raised, at: BOLD });
            screen.put(cx + 3, cy + top + 1, cut(`New ${about[kind].what.toLowerCase().replace(/s$/, '')} `, card - 3), { fg: soft, bg: on ? color : c.raised });
            home.cards.push({ x: cx, y: cy, w: card, h: high, i });
        });
        y += Math.ceil(4 / columns) * (high + 1) + (h >= 20 ? 1 : 0);
        const list = home.list = entries(), room = Math.max(1, h - y - 1);
        // Headings take a row each, so lay the list out before cutting it.
        const lines = [], first = list.findIndex(e => e.sample);
        list.forEach((e, i) => {
            if (i === 0 && !e.sample)
                lines.push({ head: files?.label(home.folder) ? `In ${files.label(home.folder)}` : 'In this folder' });
            if (i === first) {
                if (i)
                    lines.push({});
                lines.push({ head: 'Samples to try' });
            }
            lines.push({ e, i });
        });
        home.row = Math.min(home.row, list.length);
        const at = Math.max(0, lines.findIndex(l => l.i === home.row - 1));
        home.top = Math.max(at - room + 1, Math.min(home.top, home.row ? Math.max(0, at - 1) : 0), 0);
        home.lines = [];
        lines.slice(home.top, home.top + room).forEach((l, k) => {
            if (l.head)
                screen.put(x, y + k, fit(l.head, width), { fg: c.dim, bg: c.desk });
            if (!l.e)
                return;
            const on = home.row === l.i + 1, bg = on ? l.e.kind ? c[l.e.kind] : c.accent : c.desk;
            if (on)
                screen.fill(x, y + k, width, 1, ' ', { bg });
            const detail = width >= 60 ? l.e.detail ?? '' : '', space = width - strWidth(detail) - 6;
            screen.put(x + 1, y + k, l.e.kind ? '■' : '+', { fg: on ? c.onAccent : l.e.kind ? c[l.e.kind] : c.accent, bg });
            screen.put(x + 3, y + k, fit(l.e.label, space), { fg: on ? c.onAccent : c.ink, bg });
            screen.put(x + width - strWidth(detail) - 1, y + k, detail, { fg: on ? c.onAccent : c.dim, bg });
            home.lines.push({ y: y + k, i: l.i });
        });
        return screen;
    }
    async function homeKey(key) {
        const { name, ch } = key, count = home.list?.length ?? 0;
        if (home.row === 0) {
            const { columns } = home;
            if (name === 'left')
                home.col = Math.max(0, home.col - 1);
            else if (name === 'right' || name === 'tab')
                home.col = (home.col + 1) % 4;
            else if (name === 'down') {
                if (home.col + columns < 4)
                    home.col += columns;
                else
                    home.row = Math.min(1, count);
            }
            else if (name === 'up')
                home.col = Math.max(home.col - columns, home.col % columns);
            else if (name === 'enter' || ch === ' ')
                await create(kinds[home.col]);
            return;
        }
        if (name === 'up')
            home.row--;
        else if (name === 'down')
            home.row = Math.min(count, home.row + 1);
        else if (name === 'pageup' || name === 'home')
            home.row = name === 'home' ? 0 : Math.max(1, home.row - 8);
        else if (name === 'pagedown' || name === 'end')
            home.row = name === 'end' ? count : Math.min(count, home.row + 8);
        else if (name === 'enter' || ch === ' ')
            await home.list[home.row - 1].run();
        if (home.row === 0)
            home.col = Math.min(home.col, 3);
    }
    async function findKey(key) {
        const { name } = key, query = async () => { finding.info = await doc.search(finding.text); };
        if (name === 'escape' || name === 'enter' && !finding.text) {
            if (name === 'escape' && doc.kind === 'base')
                await doc.search('');
            doc.endSearch();
            finding = undefined;
            return;
        }
        if (name === 'enter' && doc.kind === 'base') {
            doc.endSearch();
            finding = undefined;
            return;
        }
        if (name === 'enter' || name === 'down')
            finding.info = doc.step(1);
        else if (name === 'up')
            finding.info = doc.step(-1);
        else if (name === 'backspace') {
            finding.text = [...finding.text].slice(0, -1).join('');
            await query();
        }
        else if (name === 'char' && !key.alt && !key.ctrl) {
            finding.text += key.ch;
            await query();
        }
        else if (name === 'paste') {
            finding.text += key.text.replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu, ' ').slice(0, 200);
            await query();
        }
    }
    async function keyboard(key) {
        typing = key.name === 'char' && !key.ctrl && doc?.kind === 'write' && !finding;
        message = undefined;
        const { name, ctrl } = key;
        if (ctrl && name !== 'char') {
            const global = { k: palette, q: quit, o: openDialog, s: () => save(), w: () => close(), z: undo, y: redo, c: () => copy(false), x: () => copy(true), v: paste, n: () => show(undefined),
                f: () => doc && app.startFind(), a: () => { if (doc?.rich)
                    doc.rich.selectAll();
                else if (doc?.kind === 'grid') {
                    const end = doc.book.used();
                    doc.anchor = { c: 0, r: 0 };
                    doc.cur = { c: Math.max(0, end.c), r: Math.max(0, end.r) };
                }
                else if (doc?.sql && doc.mode === 'query')
                    doc.sql.selectAll(); },
                g: () => doc?.kind === 'grid' ? doc.goto() : undefined, l: () => doc?.commands().find(c => c.id === 'link')?.run() }[name];
            if (global) {
                // Ending the search first keeps its highlight from outliving it.
                if (finding && !['f', 'c'].includes(name)) {
                    doc?.endSearch();
                    finding = undefined;
                }
                return global();
            }
        }
        if (name === 'f1')
            return palette();
        if (name === 'f6')
            return next(1);
        if (name === 'f8' && doc) {
            app.marking = !app.marking;
            if (app.marking)
                app.say('Arrows now select. F8 or Esc stops.');
            return;
        }
        if (!doc)
            return homeKey(key);
        if (finding)
            return findKey(key);
        if (name === 'escape' && app.marking) {
            app.marking = false;
            return;
        }
        if (await doc.key(key)) {
            // Typing over a selection ends selecting.
            if (app.marking && ['char', 'enter', 'backspace', 'delete'].includes(name))
                app.marking = false;
            return;
        }
        if (name === 'escape' && doc.rich?.range)
            doc.rich.move(doc.rich.caret);
    }
    let tabs = [], tools = [], typing = false, page, tree, painted = 0;
    function paintTop(w) {
        const c = app.colors(), screen = new Screen(w, 1), bar = { bg: c.bar };
        screen.clear(bar);
        tabs = [];
        const homeText = w >= 70 ? ' ≡ Office ' : ' ≡ ', tip = w >= 92 ? 'Ctrl+K commands ' : w >= 60 ? 'Ctrl+K ' : '';
        screen.put(0, 0, homeText, { fg: doc ? c.barInk : c.barHigh, bg: doc ? c.bar : c.raised === 0x1ffffff ? 0x13a4a5d : c.raised, at: BOLD });
        tabs.push({ x: 0, w: strWidth(homeText), home: true });
        let x = strWidth(homeText) + 1;
        const room = w - x - strWidth(tip) - 1, current = docs.indexOf(doc), size = Math.max(10, Math.min(28, Math.floor(room / Math.max(1, docs.length)) - 1)), fits = Math.max(1, Math.floor(room / (size + 1)));
        const from = Math.max(0, Math.min(current - Math.floor(fits / 2), docs.length - fits));
        docs.slice(from, from + fits).forEach(d => {
            const on = d === doc, name = fit(d.name, size - 7), text = name + (d.dirty ? ' •' : ''), wide = strWidth(text) + (on ? 6 : 4), bg = on ? app.colors().paper : c.bar;
            if (x + wide > w - strWidth(tip))
                return;
            screen.fill(x, 0, wide, 1, ' ', { bg });
            screen.put(x + 1, 0, '■', { fg: on ? app.colors()[d.kind] : themeFor('night')[d.kind], bg });
            screen.put(x + 3, 0, text, { fg: on ? app.colors().head : c.barInk, bg, at: on ? BOLD : 0 });
            tabs.push({ x, w: wide, doc: d, close: on ? x + wide - 2 : undefined });
            if (on)
                screen.put(x + wide - 2, 0, '×', { fg: app.colors().dim, bg });
            x += wide + 1;
        });
        if (tip) {
            screen.put(w - strWidth(tip), 0, tip, { fg: c.barInk, bg: c.bar });
            tabs.push({ x: w - strWidth(tip), w: strWidth(tip), palette: true });
        }
        return screen;
    }
    function paintTools(w) {
        const c = app.colors(doc?.kind ?? 'write'), screen = new Screen(w, 1), bg = c.raised;
        screen.clear({ bg });
        tools = [];
        let x = 1;
        const list = doc?.tools() ?? [];
        for (let i = 0; i < list.length; i++) {
            const tool = list[i];
            if (tool.gap) {
                screen.put(x, 0, '│', { fg: c.rule, bg });
                x += 2;
                continue;
            }
            const text = ` ${tool.label} `, n = strWidth(text);
            if (x + n > w - (i < list.length - 1 ? 4 : 0)) {
                screen.put(w - 3, 0, '…', { fg: c.accent, bg });
                tools.push({ x: w - 4, w: 4, run: palette });
                break;
            }
            screen.put(x, 0, text, { fg: tool.on ? c.onAccent : tool.accent ? c.accent : tool.dim ? c.dim : c.ink, bg: tool.on ? c.accent : bg, at: (tool.bold || tool.accent ? BOLD : 0) | (tool.italic ? ITALIC : 0) });
            tools.push({ x, w: n, run: tool.run });
            x += n;
        }
        return screen;
    }
    function paintBottom(w) {
        const c = app.colors(doc?.kind ?? 'write'), screen = new Screen(w, 1), day = c.name === 'day', bg = finding ? c.raised : c.bar;
        screen.clear({ bg });
        if (finding) {
            const label = doc.kind === 'base' ? ' Filter ' : ' Find ', end = screen.put(0, 0, label, { fg: c.onAccent, bg: c.accent, at: BOLD });
            const text = finding.text.length > w - 40 ? '…' + finding.text.slice(-(w - 41)) : finding.text, stop = screen.put(end + 1, 0, text, { fg: c.head, bg });
            screen.put(stop, 0, ' ', { bg: c.accent });
            const info = `${finding.info}   ${w >= 70 ? doc.kind === 'base' ? 'Enter keep   Esc clear' : 'Enter next   Esc done' : ''} `;
            screen.put(Math.max(stop + 2, w - strWidth(info)), 0, info, { fg: c.dim, bg });
            return screen;
        }
        const right = doc ? `${app.marking ? 'Selecting   ' : ''}${doc.status()} ` : ' ';
        const left = message ?? (doc ? doc.path && files ? files.label(doc.path) : doc.sample ? 'Sample' : doc.name : 'Arrows and Enter choose. Ctrl+Q quits.');
        screen.put(1, 0, fit(left, Math.max(8, w - strWidth(right) - 3)), { fg: message ? bad ? themeFor('night').bad : c.barHigh : c.barInk, bg: day ? c.bar : bg });
        screen.put(w - strWidth(right), 0, right, { fg: c.barInk, bg });
        return screen;
    }
    const click = list => async (e) => {
        if (e.action !== 'click')
            return true;
        message = undefined;
        const hit = list().find(t => e.col >= t.x && e.col < t.x + t.w);
        if (!hit)
            return;
        if (finding) {
            doc?.endSearch();
            finding = undefined;
        }
        if (hit.run)
            return attempt(hit.run);
        if (hit.home)
            show(undefined);
        else if (hit.palette)
            await palette();
        else if (hit.close === e.col)
            await close(hit.doc);
        else if (hit.doc) {
            if (doc?.finish)
                await doc.finish();
            show(hit.doc);
        }
    };
    async function body(e) {
        if (e.action === 'click')
            message = undefined;
        const now = performance.now(), double = e.action === 'click' && now - (last.time ?? -1e9) < 450 && last.col === e.col && last.row === e.row;
        if (e.action === 'click')
            last = double ? {} : { time: now, col: e.col, row: e.row };
        if (doc) {
            if (finding && e.action === 'click') {
                doc.endSearch();
                finding = undefined;
            }
            return attempt(() => doc.pointer({ ...e, double }));
        }
        if (e.action === 'wheel') {
            home.row = Math.max(0, Math.min(home.list.length, home.row + e.deltaRows));
            return;
        }
        const card = home.cards.find(c => e.col >= c.x && e.col < c.x + c.w && e.row >= c.y && e.row < c.y + c.h), line = home.lines.find(l => l.y === e.row);
        if (card) {
            home.row = 0;
            home.col = card.i;
            await create(kinds[card.i]);
        }
        else if (line) {
            home.row = line.i + 1;
            await home.list[line.i].run();
        }
    }
    try {
        // Explicit links take precedence over the host's normal startup list.
        // Resolve existing opaque IDs in this caller's authorized listing only.
        const destination = ui.services?.destination;
        if (destination === undefined || destination === '/office') {
            for (const path of requested)
                await open(path);
        }
        else {
            const path = canonicalPath(destination);
            const id = /^\/office\/document\/([^/]+)$/.exec(path)?.[1];
            const sample = /^\/office\/(write|grid|deck|base)$/.exec(path)?.[1];
            if (sample) {
                await entries().find(item => item.sample && item.kind === sample)?.run();
            }
            else if (id && files) {
                try {
                    const matches = files.list(files.cwd).filter(f => !f.folder && f.id === id);
                    if (matches.length === 1)
                        await open(matches[0].path, true);
                }
                catch { /* File access may have changed since navigation. */ }
            }
            if (!docs.length)
                app.say('Document unavailable', true);
        }
        if (docs.length)
            show(docs[0]);
        await runView(ui, context => {
            view = context;
            const { cols, rows } = context, c = app.colors(doc?.kind ?? 'write');
            if (cols < minimum.cols || rows < minimum.rows)
                return _jsx("column", { id: "office", focusable: true, focusStyle: {}, onKeyCapture: async (e) => { e.preventDefault(); if (e.key.ctrl && e.key.name === 'q')
                        await quit(); }, children: _jsxs("text", { children: ["TAF Office needs ", minimum.cols, "x", minimum.rows, ". Resize this window. Ctrl+Q quits."] }) });
            const bars = doc ? 3 : 2, height = app.bodyHeight = rows - bars;
            // During a long paste, letters arrive faster than anyone can see them.
            const now = performance.now(), skip = typing && ui.inputPending && page?.cols === cols && page.rows === height && now - painted < 100;
            if (skip)
                return tree;
            page = doc ? doc.paint(cols, height) : paintHome(cols, height);
            painted = now;
            return tree = _jsxs("column", { id: "office", w: cols, h: rows, bg: c.desk, focusable: true, focusStyle: {}, onKeyCapture: async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    await attempt(() => keyboard(e.key));
                }, children: [_jsx("surface", { id: "tabs", frame: paintTop(cols), onPointer: click(() => tabs), describe: () => doc ? `${doc.name}, ${about[doc.kind].name}` : 'TAF Office home' }), doc && _jsx("surface", { id: "tools", frame: paintTools(cols), onPointer: click(() => tools) }), _jsx("surface", { id: "body", frame: page, onPointer: body }), _jsx("surface", { id: "status", frame: paintBottom(cols), describe: () => message ?? doc?.status() ?? '' })] });
        }, { pointer: true, coalesceFrames: true, reuseTree: true });
    }
    finally {
        // A dropped connection or closed window must not lose work.
        for (const d of docs) {
            if (!finished && d.dirty && files?.rescue)
                try {
                    const path = files.rescue(d.name, d.path, d.serialize());
                    files.saved?.(path);
                }
                catch { /* nothing more can be done here */ }
        }
        await Promise.all(docs.map(d => d.close?.()));
    }
}
