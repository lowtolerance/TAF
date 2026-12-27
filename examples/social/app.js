// Generated from social/app.jsx with npm run build:jsx.
import { jsx as _jsx, jsxs as _jsxs } from "@lowtolerance/taf/jsx-runtime";
import { Layer, Text, MessageFeed, PresenceList, NotificationCenter, SpectatorView, createMessageFeed, createNotificationCenter, runView } from '@lowtolerance/taf';
import { createHub } from '@lowtolerance/taf/interop';
// Two local demo identities. No external accounts, network or per-frame timer.
const topic = 'demo.score.v1';
export default async function social(ui) {
    const now = () => 0; // Fixed clock for repeatable Studio stepping.
    const hub = createHub({ now, canSee: (viewer, user) => viewer === 'Pat' && user === 'Lee',
        canView: q => q.topic === topic && q.viewer.app === 'demo.chat' && q.source.app === 'demo.game' });
    const game = hub.open({ app: 'demo.game', user: 'Lee', grants: ['presence', 'share'], publish: [topic] });
    const chat = hub.open({ app: 'demo.chat', user: 'Pat', grants: ['watch', 'spectate'], subscribe: [topic] });
    const feed = createMessageFeed({ limit: 64 }), center = createNotificationCenter({ now });
    let view, score, number = 0, tab = 0, redraw;
    const refresh = () => redraw?.();
    const add = () => feed.append({ user: 'Lee', text: 'Checkpoint ' + (++number) + ' reached' });
    function update() { score.update(['Public score', 'Lee   ' + number + ' points']); }
    try {
        game.enter();
        for (let i = 0; i < 20; i++)
            add();
        await new Promise(resolve => {
            chat.subscribe(topic, event => {
                if (event.kind !== 'notice' || !event.view)
                    return;
                center.push(event, () => { view = chat.openView(event.view.token, 'pip', refresh); tab = 0; });
                resolve();
            });
            score = game.shareView(topic, 'Watch public score');
            update();
        });
        return await runView(ui, ctx => {
            redraw = ctx.invalidate;
            const { cols: w, rows: h, focused, encoding } = ctx;
            if (w < 26 || h < 9)
                return _jsx(Text, { children: "Resize or Q to quit" });
            if (view?.read()?.mode === 'full')
                return _jsx(SpectatorView, { view: view, w: w, h: h, title: "Full view", footer: "P small  Esc close" });
            const bounds = { w, h: h - 3, y: 1 };
            return _jsxs(Layer, { w: w, h: h, children: [_jsx(Text, { fg: 11, children: '1 Chat ' + feed.unread + '  2 Online  3 Alerts ' + center.unread }), tab === 0 && _jsx(MessageFeed, { ...bounds, id: "chat", feed: feed, encoding: encoding, focused: focused, scrollbar: true }), tab === 1 && _jsx(PresenceList, { ...bounds, id: "online", source: chat, onActivate: ({ user }) => { feed.append({ user: 'Pat', text: 'Hello ' + user }); tab = 0; } }), tab === 2 && _jsx(NotificationCenter, { ...bounds, id: "alerts", center: center }), view && _jsx(SpectatorView, { view: view, title: "PiP", x: w - 21, y: 1, w: 21, h: 4, bg: 0 }), _jsx(Text, { y: h - 2, fg: 14, children: view ? 'F full  X revoke  Esc close' : tab ? 'Enter select' : 'PgUp scroll  End follow' }), _jsx(Text, { y: h - 1, children: "A add  3 alerts  Q quit" })] });
        }, { pointer: true, onKey({ key }, ctx) {
                const ch = key.ch?.toLowerCase();
                if (ch === 'q')
                    return ctx.exit();
                if (key.name === 'escape') {
                    if (!view)
                        return ctx.exit();
                    view.close();
                    view = undefined;
                }
                else if (ch === 'p' || ch === 'f')
                    view?.setMode(ch === 'p' ? 'pip' : 'full');
                else if (ch === 'x') {
                    score.close();
                    view = undefined;
                    center.clear();
                }
                else if (ch === 'a') {
                    add();
                    update();
                }
                else if (['1', '2', '3'].includes(ch))
                    tab = Number(ch) - 1;
            } });
    }
    finally {
        redraw = undefined;
        view?.close();
        chat.close();
        game.close();
        center.clear();
        feed.clear();
    }
}
