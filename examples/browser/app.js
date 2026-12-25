// Generated from browser/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "@lowtolerance/taf/jsx-runtime";
import { runView } from '@lowtolerance/taf';
import { Screen, BOLD, rgb } from '@lowtolerance/taf/term/screen';
import { truncate, strWidth } from '@lowtolerance/taf/term/width';
import { createBrowser, findText } from './browser.js';
import { paintPage, selectOptions } from './engine/layout.js';
import { textContent } from './engine/html.js';
const ink = { bar: rgb(24, 31, 44), deep: rgb(13, 17, 25), text: rgb(200, 211, 230), faint: rgb(112, 125, 150), amber: rgb(255, 180, 84), cyan: rgb(111, 211, 255), field: rgb(38, 47, 66), mark: rgb(255, 232, 120) };
const theme = { base: { fg: ink.text, bg: ink.deep }, field: { fg: ink.text, bg: ink.field }, focus: { fg: ink.text, bg: ink.field }, placeholder: { fg: ink.faint }, box: { fg: ink.amber, bg: ink.bar }, title: { fg: ink.amber, at: BOLD }, selected: { fg: ink.deep, bg: ink.amber } };
const LETTERS = 'asdfghjklqwertyuiopzxcvbnm';
const TYPED = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'textarea']);
/**
 * A web browser as a TAF application. A host can pass services.web with any of
 * {home, start, search, scripts, scriptLimits, engine, allowFast, schemes, external, save, allowPrivate, pictures, encoding,
 * blocks, net} and services.preferences to keep bookmarks.
 */
export default async function carrier(ui) {
    const web = ui.services.web ?? {}, glyphs = web.encoding === 'cp437' ? { reload: 'R', home: '^', on: '*', off: '-' } : { reload: '↻', home: '⌂', on: '★', off: '☆' };
    const profile = { encoding: web.encoding ?? 'utf8', width: 'grapheme' };
    let redraw = () => { }, ctx, body = new Screen(1, 1), bar = new Screen(1, 1), strip = new Screen(1, 1), foot = new Screen(1, 1);
    let draft, edit, playing, finding, matches = [], match = -1, matchedOn, hints, ticker, beat = 0;
    const browser = createBrowser({ ...web, preferences: ui.services.preferences, onChange: () => redraw() });
    const page = () => browser.page;
    const size = () => ({ w: Math.max(1, ui.cols - 1), h: Math.max(1, ui.rows - 2 - (browser.tabs.length > 1 ? 1 : 0)) });
    const focused = () => page()?.laid?.targets.find(t => t.node === page().focus);
    const fit = (screen, w, h) => screen.cols === w && screen.rows === h ? screen : new Screen(w, h);
    function scroll(by) {
        const p = page();
        if (!p?.laid)
            return false;
        const before = p.scroll;
        p.scroll = Math.max(0, Math.min(p.laid.height - size().h, p.scroll + by));
        return p.scroll !== before;
    }
    function show(y, h = 1) {
        const p = page(), view = size().h;
        if (y < p.scroll || y + Math.min(h, view) > p.scroll + view)
            p.scroll = Math.max(0, Math.min(p.laid.height - view, y - Math.floor(view / 3)));
    }
    function step(by) {
        const p = page(), list = p?.laid?.targets;
        if (!list?.length)
            return browser.say('There are no links on this page.');
        let at = list.findIndex(t => t.node === p.focus);
        const seen = t => t.rects.some(r => r.y + r.h > p.scroll && r.y < p.scroll + size().h);
        // Start from what is on screen when the last selection has scrolled away.
        if (at < 0 || !seen(list[at])) {
            at = by > 0 ? list.findIndex(t => t.rects[0].y >= p.scroll) : list.findLastIndex(t => t.rects[0].y < p.scroll + size().h);
            if (at < 0)
                at = by > 0 ? 0 : list.length - 1;
        }
        else
            at = (at + by + list.length) % list.length;
        p.focus = list[at].node;
        show(list[at].rects[0].y, list[at].rects[0].h);
    }
    function activate(target, newTab = false, at) {
        if (!target)
            return;
        const p = page(), { node, kind } = target;
        p.focus = node;
        const live = browser.running;
        if (kind === 'canvas') {
            // Games want the keyboard as soon as you touch them.
            if (live) {
                playing = { page: p, node };
                if (at)
                    void browser.press(node, { at });
            }
            return;
        }
        if (live && !newTab && (kind !== 'field' || !(TYPED.has(target.type) || target.type === 'select' || target.type === 'file')))
            return void browser.press(node);
        if (kind === 'link')
            return void browser.visit(target.href, { newTab });
        if (kind === 'act')
            return;
        if (kind === 'summary') {
            const box = node.parent;
            if (box.attrs.open === undefined)
                box.attrs.open = '';
            else
                delete box.attrs.open;
            return browser.touch();
        }
        const { type } = target, state = p.fields.get(node) ?? {};
        if (type === 'checkbox')
            p.fields.set(node, { checked: !(state.checked ?? node.attrs.checked !== undefined) });
        else if (type === 'radio') {
            for (const t of p.laid.targets)
                if (t.type === 'radio' && t.node.attrs.name === node.attrs.name)
                    p.fields.set(t.node, { checked: t.node === node });
        }
        else if (type === 'select') {
            const options = selectOptions(node);
            if (options.length)
                edit = { page: p, live, kind: 'select', node, options, rect: target.rects[0], value: Math.max(0, state.value ?? options.findIndex(o => o.node.attrs.selected !== undefined)) };
            return;
        }
        else if (type === 'reset')
            p.fields.clear();
        else if (TYPED.has(type)) {
            show(target.rects[0].y, target.rects[0].h);
            edit = { page: p, live, kind: type === 'textarea' ? 'area' : 'line', node, rect: target.rects[0], secret: type === 'password', limit: parseInt(node.attrs.maxlength) || undefined,
                value: state.value ?? (type === 'textarea' ? textContent(node) : node.attrs.value ?? '') };
            return;
        }
        else if (type === 'file')
            return browser.say('Uploading files is not supported yet.');
        else if (type === 'button' && node.attrs.type?.toLowerCase() === 'button' && node.tag === 'button')
            return browser.say('That button only works with scripts.');
        else
            return void browser.submit(node);
        browser.touch();
    }
    function keep(value) {
        const { node, live, kind } = edit;
        page().fields.set(node, { value });
        edit = undefined;
        if (live && browser.running)
            browser.type(node, value, kind === 'select' ? undefined : 'blur');
        browser.touch();
    }
    // On a running page Enter belongs to the page first. Stay in the field if it is
    // still there, so a list or a chat can take one line after another.
    async function send() {
        const mine = edit, { node, live, value } = mine;
        if (!live || !browser.running) {
            keep(value);
            return browser.submit(node);
        }
        page().fields.set(node, { value });
        browser.type(node, value, true);
        const stay = await browser.enter(node);
        if (edit !== mine)
            return;
        if (stay && focusedOn(node))
            mine.value = page().fields.get(node)?.value ?? '';
        else
            edit = undefined;
        redraw();
    }
    const focusedOn = node => page()?.laid?.targets.find(t => t.node === node);
    function search(query) {
        finding = undefined;
        const p = page();
        if (!p?.laid || !query) {
            matches = [];
            return;
        }
        matches = findText(p.laid, query);
        matchedOn = { laid: p.laid, query };
        match = matches.findIndex(m => m.y >= p.scroll);
        if (!matches.length)
            return browser.say('"' + query + '" is not on this page.');
        if (match < 0)
            match = 0;
        showMatch();
    }
    function showMatch() {
        show(matches[match].y);
        browser.say('Match ' + (match + 1) + ' of ' + matches.length + '.');
    }
    function nextMatch(by) {
        if (!matches.length)
            return browser.say('Press / to find something first.');
        match = (match + by + matches.length) % matches.length;
        showMatch();
    }
    function label() {
        const p = page(), shown = p?.laid?.targets.filter(t => t.rects.some(r => r.y + r.h > p.scroll && r.y < p.scroll + size().h && r.x >= p.left)) ?? [];
        if (!shown.length)
            return browser.say('There are no links on this screen.');
        const two = shown.length > LETTERS.length;
        hints = { typed: '', list: shown.slice(0, LETTERS.length ** 2).map((t, i) => ({ t, name: two ? LETTERS[Math.floor(i / LETTERS.length)] + LETTERS[i % LETTERS.length] : LETTERS[i] })) };
    }
    function leave() { ctx.exit(); }
    const commands = {
        ' ': () => scroll(size().h - 2), b: () => scroll(2 - size().h), f: label, g: () => { draft = ''; ctx.focus('address'); }, r: () => void browser.reload(), h: () => void browser.open(web.home ?? 'about:home'),
        t: () => void browser.newTab(), w: () => { if (!browser.closeTab())
            leave(); }, '[': () => browser.select(browser.index - 1), ']': () => browser.select(browser.index + 1), o: () => activate(focused(), true),
        '+': () => void browser.move(1), '=': () => void browser.move(1), '/': () => { finding = ''; }, n: () => nextMatch(1), p: () => nextMatch(-1), d: () => browser.bookmark(), l: () => void browser.open('about:bookmarks'), y: () => void browser.open('about:history'),
        v: () => browser.cycleMode('reader'), c: () => browser.cycleMode('plain'), i: () => browser.togglePictures(), u: () => browser.viewSource(), j: () => void browser.toggleScripts(), k: () => browser.showConsole(), x: () => void browser.toggleFast(), m: () => { if (browser.running)
            playing = { page: page() };
        else
            browser.say('This page has no running scripts.'); }, s: () => void browser.save(), '?': () => void browser.open('about:help'), q: leave
    };
    function onKey(event) {
        const { key } = event, p = page();
        event.preventDefault();
        if (playing) {
            if (key.name === 'escape')
                playing = undefined;
            else
                browser.hold(playing.node, key);
            return;
        }
        if (hints) {
            const { list, typed } = hints;
            if (key.name !== 'char') {
                hints = undefined;
                return;
            }
            const now = typed + key.ch.toLowerCase(), hit = list.find(h => h.name === now);
            if (hit) {
                hints = undefined;
                return activate(hit.t);
            }
            hints = list.some(h => h.name.startsWith(now)) ? { list, typed: now } : undefined;
            return;
        }
        if (key.ctrl) {
            if (key.name === 'l')
                commands.g();
            else if (key.name === 'c')
                leave();
            return;
        }
        switch (key.name) {
            case 'up':
                scroll(-1);
                break;
            case 'down':
                scroll(1);
                break;
            case 'left':
                if (p)
                    p.left = Math.max(0, p.left - 8);
                break;
            case 'right':
                if (p)
                    p.left += 8;
                break;
            case 'pageup':
                scroll(2 - size().h);
                break;
            case 'pagedown':
                scroll(size().h - 2);
                break;
            case 'home':
                scroll(-1e9);
                break;
            case 'end':
                scroll(1e9);
                break;
            case 'tab':
                step(key.shift ? -1 : 1);
                break;
            case 'backtab':
                step(-1);
                break;
            case 'enter':
                activate(focused());
                break;
            case 'backspace':
                browser.move(-1);
                break;
            case 'escape':
                if (!browser.stop()) {
                    matches = [];
                    if (p)
                        p.focus = undefined;
                    browser.say('');
                }
                break;
            case 'f1':
                commands['?']();
                break;
            case 'f5':
                commands.r();
                break;
            case 'char': {
                const run = commands[key.ch] ?? commands[key.ch.toLowerCase()];
                if (run)
                    return run();
            }
        }
    }
    function onPointer(event) {
        const p = page();
        if (event.action === 'wheel') {
            scroll(event.deltaRows * 3);
            return true;
        }
        if (!p?.laid)
            return true;
        hints = undefined;
        if (event.col === body.cols - 1) {
            p.scroll = Math.round((p.laid.height - size().h) * event.row / Math.max(1, body.rows - 1));
            return true;
        }
        const id = p.laid.rows[p.scroll + event.row]?.link[p.left + event.col], target = id && p.laid.targets.find(t => t.id === id);
        if (target?.kind === 'canvas') {
            const r = target.rects[0];
            activate(target, false, { fx: (p.left + event.col - r.x + .5) / r.w, fy: (p.scroll + event.row - r.y + .5) / r.h });
        }
        else if (target) {
            playing = undefined;
            activate(target, event.ctrl);
        }
        return true;
    }
    function drawBody(w, h) {
        body = fit(body, w + 1, h);
        const p = page(), laid = p && browser.layout(w, h);
        if (playing && (playing.page !== p || !browser.running))
            playing = undefined;
        if (edit && (edit.page !== p || (laid && edit.live && !focusedOn(edit.node))))
            edit = undefined;
        if (!laid) {
            body.clear({ bg: ink.deep });
            return;
        }
        if (edit?.live) {
            edit.rect = focusedOn(edit.node).rects[0];
            // The page may change what was typed, once it has seen all of it.
            if (p.typed === p.sent && edit.kind !== 'select' && p.sent)
                edit.value = p.fields.get(edit.node)?.value ?? edit.value;
        }
        if (matchedOn && matchedOn.laid !== laid) {
            if (matches.length) {
                matches = findText(laid, matchedOn.query);
                match = Math.min(match, matches.length - 1);
            }
            matchedOn.laid = laid;
        }
        paintPage(laid, body, { left: p.left, top: p.scroll, width: w });
        const paint = (x, y, n, fg, bg, at) => {
            for (let i = 0; i < n; i++) {
                const sx = x + i - p.left, sy = y - p.scroll, k = sy * body.cols + sx;
                if (sx < 0 || sx >= w || sy < 0 || sy >= h)
                    continue;
                body.fg[k] = fg;
                body.bg[k] = bg;
                if (at !== undefined)
                    body.at[k] = at;
            }
        };
        matches.forEach((m, i) => paint(m.x, m.y, m.w, ink.deep, i === match ? ink.amber : ink.mark));
        const on = focused();
        if (on && !edit && !playing)
            for (const r of on.rects) {
                if (r.h === 1)
                    paint(r.x, r.y, r.w, ink.deep, ink.amber, BOLD);
                else
                    for (let j = 0; j < r.h; j++)
                        for (const x of [r.x, r.x + r.w - 1]) {
                            const sx = x - p.left, sy = r.y + j - p.scroll;
                            if (sx >= 0 && sx < w && sy >= 0 && sy < h)
                                body.set(sx, sy, x === r.x ? '▌' : '▐', ink.amber, body.bg[sy * body.cols + sx]);
                        }
            }
        if (hints)
            for (const { t, name } of hints.list) {
                if (!name.startsWith(hints.typed))
                    continue;
                const r = t.rects.find(r => r.y + r.h > p.scroll && r.y < p.scroll + h && r.x >= p.left);
                if (r)
                    body.put(Math.min(w - name.length, r.x - p.left), Math.max(0, r.y - p.scroll), name.toUpperCase(), { fg: ink.deep, bg: ink.mark, at: BOLD });
            }
        // A plain track when everything fits, so the page edge never moves.
        const tall = laid.height > h, thumb = tall ? Math.max(1, Math.round(h * h / laid.height)) : 0, at = tall ? Math.round((h - thumb) * p.scroll / (laid.height - h)) : 0;
        for (let y = 0; y < h; y++)
            body.set(w, y, tall && y >= at && y < at + thumb ? '█' : tall ? '│' : ' ', tall && y >= at && y < at + thumb ? ink.amber : ink.faint, ink.bar);
    }
    const buttons = [['◄', () => browser.canGoBack, () => browser.move(-1)], ['►', () => browser.canGoForward, () => browser.move(1)], [glyphs.reload, () => true, () => browser.loading ? browser.stop() : browser.reload()], [glyphs.home, () => true, commands.h]];
    function drawBar() {
        bar = fit(bar, buttons.length * 3, 1);
        bar.clear({ bg: ink.bar });
        buttons.forEach(([glyph, live], i) => bar.put(i * 3 + 1, 0, i === 2 && browser.loading ? 'x' : glyph, { fg: live() ? ink.amber : ink.faint, bg: ink.bar }));
    }
    function drawTabs() {
        const list = browser.tabs, w = ui.cols, each = Math.max(4, Math.min(26, Math.floor(w / list.length)));
        strip = fit(strip, w, 1);
        strip.clear({ bg: ink.deep });
        list.forEach((t, i) => strip.put(i * each, 0, (' ' + truncate(t.loading ? 'Loading' : t.title, each - 3)).padEnd(each - 1).slice(0, each - 1), { fg: t.active ? ink.amber : ink.faint, bg: t.active ? ink.bar : ink.deep, at: t.active ? BOLD : 0 }));
        return each;
    }
    function drawFoot() {
        const p = page(), w = ui.cols, load = browser.loading;
        foot = fit(foot, w, 1);
        foot.clear({ bg: ink.bar, fg: ink.text });
        const laid = p?.laid, view = size().h, tags = [p?.cut || laid?.truncated ? 'cut short' : '', browser.mode === 'reader' ? 'reader' : browser.mode === 'plain' ? 'plain' : '', browser.fast ? 'fast' : '',
            laid && laid.height > view ? Math.round(100 * p.scroll / (laid.height - view)) + '%' : '', '? keys'].filter(Boolean).join('  ');
        const room = w - tags.length - 3;
        let x = 1;
        if (load) {
            // The carrier wave.
            for (let i = 0; i < 6; i++)
                foot.set(x + i, 0, '░▒▓█'[Math.max(0, 3 - Math.abs((beat % 10) - i))], ink.amber, ink.bar);
            x += 7;
        }
        const kb = load && (load.got ? Math.ceil(load.got / 1024) + (load.total ? ' of ' + Math.ceil(load.total / 1024) : '') + ' KB  ' : '');
        const on = focused();
        const text = playing ? 'The page has the keys. Esc takes them back.' : hints ? 'Type a label to open it.' : load ? kb + 'Opening ' + load.url : browser.notice || (on?.kind === 'link' ? resolve(on.href) : on?.kind === 'field' && TYPED.has(on.type) ? 'Enter to type' : on?.kind === 'act' ? 'Enter to press' : on?.kind === 'canvas' ? 'Enter to play' : '') || p?.title || '';
        foot.put(x, 0, truncate(text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), Math.max(1, room - x)), { fg: browser.notice || hints || playing ? ink.amber : ink.text, bg: ink.bar });
        foot.put(w - tags.length - 1, 0, tags, { fg: ink.faint, bg: ink.bar });
    }
    function resolve(href) { try {
        return new URL(href, page().base).href;
    }
    catch {
        return href;
    } }
    function Editor() {
        const p = page(), { w, h } = size(), top = browser.tabs.length > 1 ? 2 : 1;
        if (edit.kind === 'select') {
            const width = Math.min(w, Math.max(16, ...edit.options.map(o => strWidth(o.label) + 4))), height = Math.min(h, edit.options.length + 2);
            const x = Math.max(0, Math.min(w - width, edit.rect.x - p.left)), y = Math.max(0, Math.min(h - height, edit.rect.y + 1 - p.scroll));
            return _jsx("box", { id: "choice", modal: true, x: x, y: y + top, w: width, h: height, onKeyCapture: leaveEdit, children: _jsx("menu", { id: "choices", w: width - 2, h: height - 2, defaultSelected: edit.value, items: edit.options.map(o => ({ label: o.label || ' ', disabled: o.disabled })), onActivate: ({ value }) => keep(value) }) });
        }
        const x = Math.max(0, Math.min(w - 4, edit.rect.x - p.left)), y = Math.max(0, Math.min(h - 1, edit.rect.y - p.scroll)), width = Math.min(edit.rect.w, w - x);
        const props = { value: edit.value, maxLength: edit.limit, textProfile: profile, grow: 1, focusStyle: { fg: ink.deep, bg: ink.mark }, onChange: e => { edit.value = e.value; if (edit.live && browser.running)
                browser.type(edit.node, e.value); } };
        return _jsx("row", { id: "field", modal: true, x: x, y: y + top, w: width, h: Math.min(edit.rect.h, h - y), onKeyCapture: leaveEdit, children: edit.kind === 'area' ? _jsx("editor", { id: "text", ...props }) : _jsx("input", { id: "text", password: edit.secret, ...props, onActivate: send }) });
    }
    function leaveEdit(event) {
        const { name, shift } = event.key;
        if (name !== 'escape' && name !== 'tab' && name !== 'backtab')
            return;
        event.preventDefault();
        event.stopPropagation();
        if (edit.kind === 'select')
            edit = undefined;
        else
            keep(edit.value);
        if (name !== 'escape') {
            browser.layout(size().w, size().h);
            step(name === 'backtab' || shift ? -1 : 1);
        }
    }
    // Assistive tools get words, not cells.
    function describe() {
        const p = page();
        if (!p?.laid)
            return 'No page open.';
        const lines = [];
        for (let y = p.scroll; y < Math.min(p.laid.height, p.scroll + size().h); y++)
            lines.push(p.laid.rows[y].ch.join('').trimEnd());
        const on = focused();
        return p.title + '. ' + (on ? 'Selected: ' + (on.kind === 'link' ? textContent(on.node).trim() + ', link to ' + resolve(on.href) : on.type) + '. ' : '') + lines.filter(Boolean).join('\n').slice(0, 6000);
    }
    try {
        void browser.newTab(web.url);
        return await runView(ui, context => {
            ctx = context;
            redraw = context.invalidate;
            if (browser.loading && !ticker)
                ticker = setInterval(() => { beat++; redraw(); }, 120);
            else if (!browser.loading && ticker) {
                clearInterval(ticker);
                ticker = undefined;
            }
            const { w, h } = size();
            if (ui.cols < 24 || ui.rows < 6)
                return _jsx("text", { children: "Make the window at least 24 by 6. Ctrl+C quits." });
            drawBody(w, h);
            drawBar();
            drawFoot();
            const many = browser.tabs.length > 1, each = many ? drawTabs() : 0, typing = ctx.focused === 'address';
            return _jsxs(_Fragment, { children: [_jsxs("column", { children: [_jsxs("row", { h: 1, bg: ink.bar, children: [_jsx("surface", { id: "buttons", frame: bar, accessibleLabel: "Back, forward, reload, home", onPointer: e => { if (e.action === 'click')
                                            buttons[Math.floor(e.col / 3)]?.[2](); } }), _jsx("input", { id: "address", grow: 1, textProfile: profile, accessibleLabel: "Address", value: typing ? draft ?? page()?.url ?? '' : browser.loading?.url ?? page()?.url ?? '', placeholder: "Search or type an address", focusStyle: { fg: ink.deep, bg: ink.mark }, onChange: e => { draft = e.value; }, onBlur: () => { draft = undefined; }, onActivate: e => { const value = e.value; draft = undefined; ctx.focus('page'); void browser.open(value); }, onKey: e => { if (e.key.name === 'escape' || e.key.name === 'tab' || e.key.name === 'backtab') {
                                            e.preventDefault();
                                            ctx.focus('page');
                                        } } }), _jsx("text", { w: 3, fg: browser.bookmarked ? ink.amber : ink.faint, bg: ink.bar, children: ' ' + (browser.bookmarked ? glyphs.on : glyphs.off) + ' ' })] }), many ? _jsx("surface", { id: "tabs", frame: strip, accessibleLabel: "Tabs", onPointer: e => { if (e.action === 'click' && e.col < each * browser.tabs.length)
                                    browser.select(Math.floor(e.col / each)); } }) : null, _jsx("surface", { id: "page", frame: body, focusable: true, describe: describe, onKey: onKey, onPointer: onPointer }), finding === undefined ? _jsx("surface", { id: "status", frame: foot, accessibleLabel: "Status" }) : null] }), finding !== undefined ? _jsxs("row", { id: "find", modal: true, y: ui.rows - 1, h: 1, bg: ink.bar, onKeyCapture: e => { if (e.key.name === 'escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            finding = undefined;
                        } }, children: [_jsx("text", { w: 7, fg: ink.amber, bg: ink.bar, children: ' Find ' }), _jsx("input", { id: "query", grow: 1, textProfile: profile, value: finding, focusStyle: { fg: ink.deep, bg: ink.mark }, onChange: e => { finding = e.value; }, onActivate: e => search(e.value) })] }) : null, edit ? _jsx(Editor, {}) : null] });
        }, { pointer: true, initialFocus: 'page', theme, motion: { mode: 'off' } });
    }
    finally {
        clearInterval(ticker);
        browser.close();
    }
}
