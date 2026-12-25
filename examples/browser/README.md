# Carrier

A web browser made of text. It has its own HTML parser, CSS engine, layout and image decoders in plain JavaScript, with no dependencies and no Chrome behind it. The same app runs in a terminal, over SSH or Telnet, and in the TAF preview.

```sh
npm run browser
npm run browser -- https://news.ycombinator.com
npm run browser -- http://localhost:3000 --local
```

Press `?` for the keys. Tab picks a link and Enter opens it. `F` labels every link so you can jump to one by typing. The mouse works too.

## What it does

- **Pages:** the CSS cascade with variables and media queries, floats, tables, flex rows, grids, lists, forms, frames as links, `<details>`
- **Pictures:** PNG, JPEG and GIF drawn with block characters, decoded on a separate thread
- **Other files:** text, JSON, and ANSI art with SAUCE credits
- **Other networks:** Gopher, Gemini and Finger
- **Browsing:** tabs, history, bookmarks, find, forms with GET and POST, cookies for the visit, reader view, page source

## What it does not do

- **It never runs scripts.** Pages built entirely by JavaScript will look empty.
- It does not show WebP, AVIF or SVG pictures, web fonts, background pictures or anything positioned on top of the page.
- It does not upload files or play sound and video. Media becomes a link.
- Layout runs on the caller's thread. Real article pages took up to about 0.3 seconds on a small server.

## Put it on a board

Pass a `web` service to the app. Every setting is optional.

```js
import carrier from './examples/browser/app.js'

await runApp(session, carrier, {
  preferences,                       // a TAF settings handle, keeps bookmarks
  web: {
    home: 'nightline://welcome',
    encoding: 'cp437', blocks: 'half',        // for classic terminals
    schemes: {
      async nightline(url, {signal}) {        // your own pages, written as HTML
        return {type: 'text/html', body: await boardPage(url, signal)}
      }
    },
    external(url) {                           // telnet:, irc:, mailto: and so on
      return dialOut(url)                     // return true if you handled it
    },
    save: async (name, bytes) => storeFile(name, bytes)
  }
})
```

**Network safety.** Callers choose the address, but the board makes the request. By default no page, picture, stylesheet or redirect can reach loopback, private or link-local addresses. The check runs on the address each socket connects to, so a name that changes its answer does not get through. Leave `allowPrivate` off for anyone but yourself. A host still decides who may use the browser and how much, and a caller's requests come from the host's IP address.

A web page can link to a host's own scheme, so **a `schemes` handler must not change anything on a plain visit.** Web pages cannot load host pages as pictures or stylesheets, or post forms to them.

## Parts that could move into TAF

Each file in `engine/` works alone. None of them know about the browser's screen.

| File | What it could become |
| --- | --- |
| `layout.js`, `style.js`, `css.js`, `html.js` | A rich document component: help pages, bulletins and mail written as HTML |
| `picture.js`, `image.js`, `decoder.js` | The picture component proposed in issue 35 |
| `net.js` | A guarded fetch service any app can be granted |
| `smallnet.js` | Gopher, Gemini and Finger clients |
| `schemes` in `net.js` | Internal links between applications |
| Link labels, find and field editing in `app.jsx` | Shared behavior for any scrolling view |
