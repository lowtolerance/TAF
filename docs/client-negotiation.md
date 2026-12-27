# Terminal discovery for TAF 1.6

A host identifies a client once, before creating its session. A view can read effective display and input settings even if the host never asks the terminal a question.

## Try it

Use `taf studio --detect` or `taf start src/app.js --detect` in a local interactive terminal. Omit the flag for passive operation. Use `--profile ansi`, `--profile modern` or `--plain` separately to force a display path. An explicit `--mouse` setting still controls session input. Browser Studio, capture, replay and cell hosts never need a wire query.

## Network or custom host

Call `detectClient` directly at the start of the SSH or Telnet connection callback, after admission and before any asynchronous work. Import it ahead of time so the listener can receive buffered typeahead synchronously.

```js
import { detectClient, inspectClient } from '@lowtolerance/taf/term/client';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';

export function connectApp(app, policy) {
  return async transport => {
    let session;
    try {
      const caps = await detectClient(transport, {
        plain: policy.plain,
        timeoutMs: 400,
        choices: policy.textPreferences,
        allow: {
          mouse: policy.pointer === true,
          keyboard: policy.keyboard === true,
          pixelMouse: policy.pixelMouse === true,
          sixel: policy.sixel === true,
          kittyGraphics: policy.kitty === true,
        },
      });
      const {status, client, features} = inspectClient(transport);
      // Keep this optional diagnostic private to the host.
      policy.onReport?.({status, client, features});
      session = new TerminalSession(transport, {plain: policy.plain});
      await runApp(session, app);
    } finally {
      if (session) session.close();
      else transport.close();
    }
  };
}
```

`detectClient` opts in to read-only inquiries. Its result is the installed transport profile. Use the returned caps with the existing [bitmap host](bitmap.md) and a per-caller request. Explicit grants are necessary to enable newly detected SGR mouse input, Sixel or Kitty graphics. A Kitty grant also permits the APC query, so enable this only on paths where the control string is safe. Existing host assertions remain authoritative. A plain host must pass plain at both stages. When changing font, cell geometry or permissions, retire the surface and revalidate the assertions before reuse.

Call `inspectClient(transport)` alone for passive diagnostics. `identifyClient(term, env)` accepts a caller's hints. Never pass the server environment for a remote caller. A family can be ambiguous, especially `xterm-256color` over SSH. The registry normalizes known names and bounded version tokens. It discards opaque session IDs. Treat these reports as untrusted and never use them for identity or authorization.

`clientCaps(base, choices)` applies saved encoding and color preferences without I/O. It rebuilds the encoder, decoder and encoding-specific quirks. A mouse preference may retain or disable an existing grant. It cannot add one. These defaults follow the two-step design explored in [#36](https://github.com/lowtolerance/TAF/pull/36). This implementation leaves the cursor, rendition and screen contents alone. Encoding follows hints and explicit choices.

## In an application

```js
import { capabilitiesFor } from '@lowtolerance/taf/term/client';

export function instructions(ui) {
  const {pointer, plain, cols} = capabilitiesFor(ui);
  return pointer && !plain && cols >= 50 ? 'Click a row or press Enter' : 'Press Enter';
}
```

Read a fresh frozen snapshot after resize or changes to motion settings. It includes rows, columns, encoding, color (zero for plain), cell delivery, reduced motion, pointer availability and key phases. A child receives its own view. Host identity, raw replies, terminal controls and other applications' services stay outside the snapshot. Ask the scoped audio service about playback. Use the existing keyboard path even if the client reports support for other protocols.

## How discovery works

| Signal | Use | Limits |
| --- | --- | --- |
| TERM, TTYPE, locale, COLORTERM, program and local environment hints | Resolve a known family and text profile. Windows Terminal, Kitty, iTerm2, WezTerm, Ghostty, Alacritty, foot, VTE, Konsole and Contour have truecolor hints. | SyncTERM, NetRunner, Qodem and ANSI-BBS start with CP437. PuTTY and generic xterm retain conservative hints. Screen, tmux, basic, web, redirected stdio and plain paths skip probes. |
| Primary DA | Identify a CTerm signature or a VT family. Treat option 4 in classes 61–65 as Sixel evidence. | A VT100 option 4 has another meaning. A missing response leaves the text path intact. |
| CTerm attributes | Record protocol revision, fonts, palette, bright backgrounds, Sixel, mouse, physical keys and gamepad. Extended palette can select 256 colors. | CP437 keeps the text renderer. A CTerm revision is independent of the application version. Mouse availability alone does not specify SGR. Native audio negotiation remains separate. |
| XTVERSION, CSI 16 t, DECRQM | Record normalized identity, cell height and width, SGR mouse, bracketed paste and synchronized output. | A missing feature means unknown. A mode report does not enable a mode. Sixel needs positive dimensions at most 512 pixels per cell axis. |
| Kitty keyboard query and optional Kitty graphics query | Record current keyboard flags including zero. Check a unique image ID and an exact OK for graphics. | Keyboard state never implies graphics support. See [advanced input](input-1.6.md#advanced-byte-input) for action ownership. No keys are remapped by probing. |

The first round sends DA1. A recognized path can receive a second batch ending in DA1. The second reply acts as an ordering barrier. The total deadline defaults to 400 ms and accepts 1–2000 ms. Timeout leaves the original profile and validated choices in effect. Incomplete observations remain diagnostic only. A stuck writer or flood closes the transport. Budgets are 16 KiB total startup input, 4 KiB typeahead and 256 bytes per potential reply.

Use exactly one reader. Negotiation buffers typing until TerminalSession claims it. After a timeout only, the decoder briefly filters outstanding replies for up to 250 ms with a 100 ms fragment deadline. After that, indistinguishable late traffic reaches the ordinary decoder. Raw and binary transfers bypass the filter. No DSR or cursor-position probe competes with door latency measurement. Never run discovery inside a transfer, embedded app or outbound terminal. Skip probing on paths with unpredictable control-string handling.

## Verification

Run `node --test test/term/client.test.js`, `npm run check:clients`, `npm run check:package` and `npm run verify`. The SSH fixture uses xterm.js. The Telnet fixture simulates CTerm. Other byte transcripts and the 200-caller isolation test are synthetic. Physical clients still need testing with their installed versions, fonts, settings, transports and intermediate multiplexers. See the [ecosystem audit](w10-ecosystem.md) for adoption work.

Protocol references include [xterm controls](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html), [CTerm](https://syncterm.bbsdev.net/cterm.html), [Kitty graphics](https://sw.kovidgoyal.net/kitty/graphics-protocol/) and [Kitty keyboard](https://sw.kovidgoyal.net/kitty/keyboard-protocol/).
