// Generated from office/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
// TAF Office: Write, Grid, Deck and Base in one window.
import { SplitPane, runView } from '@lowtolerance/taf';
import { BOLD, ITALIC, Screen } from '@lowtolerance/taf/term/screen';
import { strWidth } from '@lowtolerance/taf/term/width';
import { canonicalPath } from '@lowtolerance/taf/ui/routes';
import { ask, choose, pick } from './dialogs.js';
import { homeDescription, homeScreen } from './home.js';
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
    const home = { row: 0, col: 0, folder: files?.cwd };
    let pair, splitWidth, previous;
    const mode = () => app.prefs.mode === 'day' ? 'day' : 'night';
    app.colors = kind => themeFor(mode(), kind, app.encoding, ui.capabilities);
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
        if (finding)
            doc?.endSearch();
        if (doc && doc !== next && docs.includes(doc)) {
            if (doc.kind === 'grid')
                doc.finish();
            previous = doc;
        }
        if (next && !pair?.includes(next))
            pair = undefined;
        if (!next) {
            home.list = undefined;
            home.row = 0;
        }
        doc = next;
        last = {};
        app.marking = false;
        finding = undefined;
    }
    function otherPane() {
        return pair && doc ? (doc === pair[0] ? pair[1] : pair[0]) : undefined;
    }
    async function switchTo(target) {
        if (target === doc || !docs.includes(target))
            return;
        show(target);
    }
    async function split(choose = false) {
        if (!doc)
            return;
        if (pair && !choose) {
            pair = undefined;
            return;
        }
        const original = doc, rest = docs.filter(d => d !== doc);
        let beside = rest[0];
        if (rest.length !== 1 || choose) {
            const items = rest.map(d => ({ label: d.name, detail: about[d.kind].name, doc: d }));
            items.push(...kinds.map(kind => ({ label: 'New ' + about[kind].what.toLowerCase().slice(0, -1), kind })));
            const item = await app.pick({ title: 'Open beside ' + doc.name, items, selected: Math.max(0, rest.indexOf(previous)) });
            if (!item)
                return;
            beside = item.doc ?? await create(item.kind);
            if (!beside)
                return;
        }
        pair = [original, beside];
        show(original);
        if (original.focusMode)
            original.toggleFocus();
        if (beside.focusMode)
            beside.toggleFocus();
    }
    function next(by) {
        if (otherPane())
            return switchTo(otherPane());
        if (!doc && docs.includes(previous))
            return switchTo(previous);
        if (docs.length)
            return switchTo(docs[(docs.indexOf(doc) + by + docs.length) % docs.length]);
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
        for (let n = 2; docs.some(d => d.name === name) || memory.has(name); n++)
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
    function sessionFiles() {
        const opened = new Set(docs.map(d => d.path));
        return [...memory.keys()].filter(path => !opened.has(path)).map(path => {
            const kind = kindOf(path);
            return { label: path, kind, detail: about[kind].name, group: 'Saved this session',
                run: () => add(new about[kind].make(app, { name: baseName(path), path, text: memory.get(path) })) };
        });
    }
    async function openDialog() {
        if (!files) {
            const items = sessionFiles();
            if (!items.length)
                return app.say('This preview cannot reach your files. Run npm run office in a terminal.');
            const item = await app.pick({ title: 'Saved this session', items });
            return item?.run();
        }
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
        const name = baseName(path);
        const lost = target.loses?.(name);
        if (lost && (path !== target.path || target.accepted !== lost)) {
            const answer = await app.choose({ title: 'Save as CSV?', message: `A CSV file cannot keep ${lost}.\nA .grid workbook keeps everything.`, answers: [{ label: 'Save as .grid', value: 'grid' }, { label: 'CSV anyway', value: 'csv' }, { label: 'Cancel', value: 'no' }] });
            if (answer === 'grid')
                return saveAs(target, name.replace(/\.[^.]*$/, '.grid'));
            if (answer !== 'csv')
                return false;
        }
        // Leave the original path, formatting and dirty flag alone until the
        // destination is safely written. A cancelled or failed copy is a no-op.
        const plain = target.plain;
        const text = target.kind === 'grid' ? target.serialize(name) : target.serialize();
        if (files)
            files.write(path, text);
        else
            memory.set(path, text);
        if (target.kind === 'grid') {
            target.accepted = lost;
            if (/\.(csv|tsv)$/i.test(name))
                target.book.separator = target.separatorFor(name);
        }
        Object.assign(target, { name, path });
        if (target.kind === 'write' && target.plain !== plain)
            target.load(text);
        target.markSaved();
        app.say(files ? `Saved ${files.label(path)}` : 'Kept until this preview closes. Run npm run office to save real files.');
        return true;
    }
    async function save(target = doc) {
        if (!target)
            return false;
        if (target.finish && await target.finish() === false)
            return false;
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
            return store(target, target.path);
        });
    }
    async function saveAs(target = doc, suggested) {
        if (!target)
            return false;
        if (target.finish && await target.finish() === false)
            return false;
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
            if (target.kind !== 'base' && path === target.path)
                return save(target);
            if (path !== target.path && (files ? files.exists(path) : memory.has(path))) {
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
                if (pair?.includes(target))
                    pair[pair.indexOf(target)] = copy;
                await target.close();
                show(copy);
                app.say(`Saved ${files.label(path)}. You are now working in ${copy.name}, not ${name}.`);
                return true;
            }
            return store(target, path);
        });
    }
    async function close(target = doc) {
        if (!target)
            return true;
        if (target.finish && await target.finish() === false) {
            show(target);
            return false;
        }
        if (target.dirty) {
            const answer = await app.choose({ title: 'Save changes?', message: `${target.name} has changes you have not saved.`, answers: [{ label: 'Save', value: 'save' }, { label: 'Don’t save', value: 'drop' }, { label: 'Cancel', value: 'no' }] });
            if (!answer || answer === 'no' || (answer === 'save' && !(await save(target))))
                return false;
        }
        const at = docs.indexOf(target);
        const remaining = pair?.includes(target) ? pair.find(d => d !== target) : undefined;
        if (remaining)
            pair = undefined;
        if (previous === target)
            previous = undefined;
        docs.splice(at, 1);
        await target.close?.();
        if (doc === target)
            show(remaining ?? docs[Math.min(at, docs.length - 1)]);
        return true;
    }
    async function quit() {
        for (const target of [...docs]) {
            if (target.dirty || target.edit)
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
    function pendingField() {
        if (doc?.kind !== 'base' || !doc.edit)
            return false;
        app.say('Enter saves the field. Esc cancels.');
        return true;
    }
    app.startFind = () => {
        if (pendingField())
            return;
        if (doc?.kind === 'grid')
            doc.finish();
        finding = { text: '', info: '' };
    };
    // A toolbar or palette action may change the selection or switch sheets.
    // Inspecting data and completing a formula leave the draft in place.
    function editorAction(action) {
        if (!doc.edit || action.duringEdit)
            return action.run();
        if (pendingField())
            return;
        if (doc.kind === 'grid')
            doc.finish();
        return action.run();
    }
    const undo = async () => { if (doc && !pendingField() && !(await doc.undo()))
        app.say('Nothing to undo'); };
    const redo = async () => { if (doc && !pendingField() && !(await doc.redo()))
        app.say('Nothing to redo'); };
    const copy = async (cutting) => {
        if (!doc || (cutting && pendingField()))
            return;
        if (doc.kind === 'grid')
            doc.finish();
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
            ...(doc ? doc.commands().map(item => ({ ...item, run: () => editorAction(item) })) : []),
            ...(doc ? [{ label: 'Find…', key: 'Ctrl+F', words: 'search filter', run: () => app.startFind() }, { label: 'Undo', key: 'Ctrl+Z', run: undo }, { label: 'Redo', key: 'Ctrl+Y', run: redo },
                { label: 'Cut', key: 'Ctrl+X', run: () => copy(true) }, { label: 'Copy', key: 'Ctrl+C', run: () => copy(false) }, { label: 'Paste', key: 'Ctrl+V', run: paste },
                ...(doc.rich ? [{ label: 'Select all', key: 'Ctrl+A', run: () => doc.rich.selectAll() }] : []),
                { label: 'Save', key: 'Ctrl+S', run: () => save() }, { label: doc.kind === 'base' ? 'Save a copy as…' : 'Save as…', words: 'export rename', run: () => saveAs() }, { label: 'Close', key: 'Ctrl+W', words: 'tab', run: () => close() }] : []),
            ...kinds.map(kind => ({ label: `New ${about[kind].what.toLowerCase().replace(/s$/, '')}`, words: `create ${about[kind].name} file`, run: () => create(kind) })),
            { label: 'Open…', key: 'Ctrl+O', words: 'file load', run: openDialog }, { label: 'Home', words: 'start recent samples', run: () => show(undefined) },
            ...(doc ? [{ label: pair ? 'Close split view' : 'Split view…', key: 'F9', words: 'beside side by side compare', run: () => split() },
                { label: 'Choose document beside this one…', words: 'split pair compare', run: () => split(true) }] : []),
            ...(otherPane() ? [{ label: 'Switch panes', key: 'F6', run: () => next(1) },
                { label: 'Resize split', key: 'F10', run: resizeSplit }] : []),
            ...docs.filter(d => d !== doc).map(d => ({ label: `Go to ${d.name}`, words: 'switch tab', run: () => switchTo(d) })),
            { label: mode() === 'day' ? 'Dark mode' : 'Light mode', words: 'theme night day appearance', run: () => app.setPref('mode', mode() === 'day' ? 'night' : 'day') },
            ...(doc ? [{ label: `${app.marking ? 'Stop' : 'Start'} selecting with the arrows`, key: 'F8', words: 'mark extend shift', run: () => { app.marking = !app.marking; } }] : []),
            { label: 'Quit', key: 'Ctrl+Q', words: 'exit leave', run: quit },
        ];
    }
    async function palette() {
        const item = await app.pick({ title: doc ? `${about[doc.kind].name} commands` : 'Commands', items: commands(), placeholder: 'What do you want to do?' });
        await item?.run();
    }
    function entries() {
        const list = docs.map(d => ({ label: d.name, kind: d.kind, group: 'Open documents',
            detail: d.dirty ? 'Unsaved' : about[d.kind].name, run: () => switchTo(d) }));
        if (files) {
            const opened = new Set(docs.map(d => d.path));
            try {
                for (const f of files.list(home.folder))
                    if (!f.folder && !opened.has(f.path))
                        list.push({ label: f.name, kind: f.kind, detail: ago(f.time, Date.now()), group: 'In this folder', run: () => open(f.path) });
            }
            catch (error) {
                app.say(error.message, true);
            }
            list.push({ label: 'Open another file…', detail: 'Ctrl+O', group: 'In this folder', run: openDialog });
        }
        if (!files)
            list.push(...sessionFiles());
        for (const s of samples)
            list.push({ label: s.name, kind: s.kind, detail: about[s.kind].name, group: 'Samples to try', sample: true, run: async () => {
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
        home.list ??= entries();
        return homeScreen(home, w, h, app.colors('write'), { docs, local: !!files });
    }
    async function homeKey(key) {
        const { name, ch } = key, count = home.list?.length ?? 0;
        if (name === 'f5') {
            home.list = undefined;
            home.row = 0;
            return;
        }
        if (name === 'char' && /^[1-4]$/.test(ch) && !key.ctrl && !key.alt)
            return create(kinds[Number(ch) - 1]);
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
        if (home.second && name === 'right' && home.row < home.second)
            home.row = Math.min(count, home.second + home.row - 1);
        else if (home.second && name === 'left' && home.row >= home.second)
            home.row = Math.min(home.second - 1, home.row - home.second + 1);
        else if (name === 'up')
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
                    doc.finish();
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
            return next(key.shift ? -1 : 1);
        if (name === 'f9' && doc)
            return split();
        if (name === 'f10' && otherPane())
            return resizeSplit();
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
    let tabs = [], tools = [], typing = false, tree, painted = 0, lastSize, paired;
    function resizeSplit() {
        if (paired)
            view.focus('divider');
        else
            app.say('Widen to 89 columns to resize the split');
    }
    function paintTop(w) {
        const c = app.colors(), screen = new Screen(w, 1), bar = { bg: c.bar };
        screen.clear(bar);
        tabs = [];
        const homeText = w >= 70 ? ' ≡ Office ' : ' ≡ ';
        const menu = w >= 92 ? ' Ctrl+K commands ' : w >= 60 ? ' Ctrl+K ' : ' F1 ';
        const toggle = doc && w >= 70 ? pair ? ' F9 Single ' : ' F9 Split ' : '';
        const tip = toggle + menu;
        screen.put(0, 0, homeText, { fg: doc ? c.barInk : c.barHigh, bg: doc ? c.bar : themeFor('night', undefined, app.encoding, ui.capabilities).raised, at: BOLD });
        tabs.push({ x: 0, w: strWidth(homeText), home: true });
        let x = strWidth(homeText) + 1;
        const room = w - x - strWidth(tip) - 1, current = docs.indexOf(doc), size = Math.max(10, Math.min(28, Math.floor(room / Math.max(1, docs.length)) - 1)), fits = Math.max(1, Math.floor(room / (size + 1)));
        const from = Math.max(0, Math.min(current - Math.floor(fits / 2), docs.length - fits));
        docs.slice(from, from + fits).forEach(d => {
            const on = d === doc, name = fit(d.name, size - 8), text = name + (d.dirty ? ' *' : ''), wide = strWidth(text) + (on ? 6 : 4), bg = on ? app.colors().paper : c.bar;
            if (x + wide > w - strWidth(tip))
                return;
            screen.fill(x, 0, wide, 1, ' ', { bg });
            screen.put(x + 1, 0, '■', { fg: on ? app.colors()[d.kind] : themeFor('night', undefined, app.encoding, ui.capabilities)[d.kind], bg });
            screen.put(x + 3, 0, text, { fg: on ? app.colors().head : c.barInk, bg, at: on ? BOLD : 0 });
            tabs.push({ x, w: wide, doc: d, close: on ? x + wide - 2 : undefined });
            if (on)
                screen.put(x + wide - 2, 0, app.encoding === 'cp437' ? 'x' : '×', { fg: app.colors().dim, bg });
            x += wide + 1;
        });
        if (toggle) {
            screen.put(w - tip.length, 0, toggle, { fg: pair ? c.barHigh : c.barInk, bg: pair ? themeFor('night', undefined, app.encoding, ui.capabilities).select : c.bar });
            tabs.push({ x: w - tip.length, w: toggle.length, run: () => split() });
        }
        screen.put(w - menu.length, 0, menu, { fg: c.barInk, bg: c.bar });
        tabs.push({ x: w - menu.length, w: menu.length, palette: true });
        return screen;
    }
    function paintTools(w) {
        const c = app.colors(doc?.kind ?? 'write'), screen = new Screen(w, 1), bg = c.raised;
        screen.clear({ bg });
        tools = [];
        const label = ' ' + about[doc.kind].name + ' ';
        screen.put(0, 0, label, { fg: c.onAccent, bg: c.accentPaper ?? c.accent, at: BOLD });
        let x = label.length + 1;
        const list = doc?.tools() ?? [];
        for (let i = 0; i < list.length; i++) {
            const tool = list[i];
            if (tool.gap) {
                if (x + 6 <= w) {
                    screen.put(x, 0, '│', { fg: c.rule, bg });
                    x += 2;
                }
                continue;
            }
            const text = ` ${tool.label} `, n = strWidth(text);
            if (x + n > w - (i < list.length - 1 ? 4 : 0)) {
                screen.put(w - 3, 0, '…', { fg: c.accent, bg });
                tools.push({ x: w - 4, w: 4, run: palette });
                break;
            }
            screen.put(x, 0, text, { fg: tool.on ? c.onAccent : tool.accent ? c.accent : tool.dim ? c.dim : c.ink, bg: tool.on ? c.accent : bg, at: (tool.bold || tool.accent ? BOLD : 0) | (tool.italic ? ITALIC : 0) });
            tools.push({ x, w: n, run: () => editorAction(tool) });
            x += n;
        }
        return screen;
    }
    function paintBottom(w) {
        const c = app.colors(doc?.kind ?? 'write'), screen = new Screen(w, 1), day = c.name === 'day', bg = finding ? c.raised : c.bar;
        screen.clear({ bg });
        if (finding) {
            const label = doc.kind === 'base' ? ' Filter ' : ' Find ', end = screen.put(0, 0, label, { fg: c.onAccent, bg: c.accentPaper ?? c.accent, at: BOLD });
            const text = finding.text.length > w - 40 ? '…' + finding.text.slice(-(w - 41)) : finding.text, stop = screen.put(end + 1, 0, text, { fg: c.head, bg });
            screen.put(stop, 0, ' ', { bg: c.accentPaper ?? c.accent });
            const info = `${finding.info}   ${w >= 70 ? doc.kind === 'base' ? 'Enter keep   Esc clear' : 'Enter next   Esc done' : ''} `;
            screen.put(Math.max(stop + 2, w - strWidth(info)), 0, info, { fg: c.dim, bg });
            return screen;
        }
        if (view.focused === 'divider' && paired) {
            screen.put(1, 0, fit('Resize split    Left / Right    Shift moves 5 columns    Enter or Esc to edit', w - 2), { fg: c.barHigh, bg });
            return screen;
        }
        const focus = doc?.focusMode ? ' F7 Exit focus ' : '';
        if (focus)
            screen.put(0, 0, focus, { fg: c.onAccent, bg: c.accentPaper ?? c.accent, at: BOLD });
        const help = w >= 74 ? '1-4 New   Arrows + Enter Open   F5 Refresh   Ctrl+Q Quit' : 'Arrows + Enter Open   Ctrl+Q Quit';
        const location = doc?.path && files ? files.label(doc.path) : doc?.sample ? 'Sample' : doc?.name;
        const left = message ?? (doc ? location : help);
        const side = otherPane() && !focus ? paired ? 'F6 Switch   F10 Resize' : 'F6 Switch   Split paused' : '';
        const status = doc ? (app.marking ? 'Selecting   ' : '') + doc.status() : '';
        const available = w - focus.length - 2;
        const right = fit([side && strWidth(side + status) + 18 <= available ? side : '', status].filter(Boolean).join('   '), Math.max(0, available - (message ? Math.min(available, strWidth(message) + 2) : 10)));
        screen.put(focus.length + 1, 0, fit(left, available - strWidth(right) - (right ? 2 : 0)), { fg: message ? bad ? themeFor('night', undefined, app.encoding, ui.capabilities).bad : c.barHigh : c.barInk, bg: day ? c.bar : bg });
        screen.put(w - strWidth(right) - 1, 0, right, { fg: c.barInk, bg });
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
        view.focus('office');
        if (hit.run)
            return attempt(hit.run);
        if (hit.home)
            show(undefined);
        else if (hit.palette)
            await palette();
        else if (hit.close === e.col)
            await close(hit.doc);
        else if (hit.doc)
            await attempt(() => switchTo(hit.doc));
    };
    async function body(e) {
        if (e.action === 'click') {
            message = undefined;
            view.focus('office');
        }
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
        const card = home.cards.find(c => e.col >= c.x && e.col < c.x + c.w && e.row >= c.y && e.row < c.y + c.h), line = home.lines.find(l => l.y === e.row && e.col >= l.x && e.col < l.x + l.w);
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
    // Only the active editor receives input. An inactive pane is a live view
    // of the same document instance, with no extra file or database handles.
    function pane(target, w, h) {
        const active = target === doc, c = app.colors(target.kind);
        const inspector = active ? target.inspector?.(w, h) : undefined;
        let page;
        app.reference = !active;
        try {
            page = target.paint(w - (inspector?.w ?? 0), h);
        }
        finally {
            app.reference = false;
        }
        const activate = e => {
            if (e.action !== 'click')
                return;
            view.focus('office');
            return attempt(() => switchTo(target));
        };
        let bar;
        if (!active) {
            bar = new Screen(w, 1);
            bar.clear({ bg: c.raised });
            bar.put(1, 0, fit(target.name, w - 13), { fg: c.accent, bg: c.raised, at: BOLD });
            bar.put(w - 11, 0, 'F6 Switch', { fg: c.soft, bg: c.raised });
        }
        return _jsxs("column", { w: w, h: h + Number(!doc.focusMode), children: [!doc.focusMode && (active ?
                    _jsx("surface", { id: "tools", frame: paintTools(w), onPointer: click(() => tools), describe: () => about[target.kind].name + ' tools. F1 for commands.' }) :
                    _jsx("surface", { id: "other-title", frame: bar, onPointer: activate, describe: () => target.name + '. F6 to switch.' })), _jsxs("row", { w: w, h: h, children: [_jsx("surface", { id: active ? 'body' : 'other-body', frame: page, onPointer: active ? body : activate, describe: () => active ? target.describe?.() ?? target.name : target.name + '. F6 to edit.' }), inspector?.view] })] });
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
            app.encoding = context.encoding;
            const { cols, rows } = context, c = app.colors(doc?.kind ?? 'write');
            if (cols < minimum.cols || rows < minimum.rows)
                return _jsx("column", { id: "office", accessibleLabel: "TAF Office", focusable: true, focusStyle: {}, onKeyCapture: async (e) => { e.preventDefault(); if (e.key.ctrl && e.key.name === 'q')
                        await quit(); }, children: _jsxs("text", { children: ["TAF Office needs ", minimum.cols, "x", minimum.rows, ". Resize this window. Ctrl+Q quits."] }) });
            const focus = doc?.focusMode, bars = focus ? 1 : doc ? 3 : 2, height = app.bodyHeight = rows - bars;
            paired = !!otherPane() && !focus && cols >= 2 * minimum.cols + 1 && cols <= 300 && rows - bars + 1 <= 120;
            // During a long paste, letters arrive faster than anyone can see them.
            const now = performance.now();
            if (typing && ui.inputPending && lastSize?.cols === cols && lastSize.rows === rows && lastSize.doc === doc && now - painted < 100)
                return tree;
            lastSize = { cols, rows, doc };
            painted = now;
            return tree = _jsxs("column", { id: "office", accessibleLabel: "TAF Office", w: cols, h: rows, bg: c.desk, focusable: true, focusStyle: {}, onKeyCapture: async (e) => {
                    if (e.target === 'divider' && !e.key.ctrl && !e.key.alt && ['left', 'right', 'home', 'end'].includes(e.key.name))
                        return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.target === 'divider') {
                        context.focus('office');
                        if (['enter', 'escape', 'f10'].includes(e.key.name))
                            return;
                    }
                    await attempt(() => keyboard(e.key));
                }, children: [!focus && _jsx("surface", { id: "tabs", frame: paintTop(cols), onPointer: click(() => tabs), describe: () => doc ? `${doc.name}, ${about[doc.kind].name}` : 'TAF Office home' }), !doc ? _jsx("surface", { id: "body", frame: paintHome(cols, height), onPointer: body, describe: () => homeDescription(home) }) :
                        paired ? _jsxs(SplitPane, { id: "divider", w: cols, h: height + 1, size: splitWidth ?? Math.floor(cols / 2), minFirst: minimum.cols, minSecond: minimum.cols, focused: context.focused, accessibleLabel: "Document width", onResize: n => { splitWidth = n; }, children: [({ w }) => pane(pair[0], w, height), ({ w }) => pane(pair[1], w, height)] }) : pane(doc, cols, height), _jsx("surface", { id: "status", frame: paintBottom(cols), describe: () => message ?? doc?.status() ?? 'Arrows and Enter choose. Ctrl+Q quits.', onPointer: e => { if (e.action === 'click' && focus && !finding && e.col < 15)
                            return keyboard({ name: 'f7' }); } })] });
        }, { pointer: true, coalesceFrames: true, reuseTree: true });
    }
    finally {
        // A dropped connection or closed window must not lose work.
        for (const d of docs) {
            if (!finished && files?.rescue && d.kind === 'grid' && d.edit) {
                try {
                    d.finish();
                }
                catch { /* rescue the last complete workbook */ }
            }
            if (!finished && d.dirty && files?.rescue)
                try {
                    const name = d.loses?.() ? d.name.replace(/\.[^.]*$/, '.grid') : d.name;
                    const path = files.rescue(name, d.path, d.kind === 'grid' ? d.serialize(name) : d.serialize());
                    files.saved?.(path);
                }
                catch { /* nothing more can be done here */ }
        }
        await Promise.all(docs.map(d => d.close?.()));
    }
}
