# Native devices in TAF Studio

Use a trusted local checkout, Node 24 and a C11 compiler (cc on Linux,
MinGW GCC on Windows, or set CC to a compiler executable). Install repository
dependencies with npm ci --ignore-scripts. Hosted Studio sessions have no
access to these commands. Run from the repository root in an interactive
terminal at least 72 columns by 22 rows.

## E7 · Edit, preview, build and flash

```sh
npm run studio -- --embedded preview a2
npm run studio -- --embedded build a2
```

The equivalent shortcut is npm run studio:embedded -- preview a2.
Choose a2, a2-update, esp32s3, rp2350 or stm32. The preview compiles the actual C
shell for your computer. It simulates display, buttons, timers and a RAM
preset slot. It does not drive sound, GPIO, radios or removable media.
Edit examples/panel/app.jsx for shared controls or embedded/esp32s3/main
for native adapters. Saving the JSX, C or header files recompiles the preview.
A successful reload starts fresh. A compiler error leaves the last good
preview running. Never use untrusted C sources.

| Input | Action |
| --- | --- |
| Arrows, Enter, Escape | Navigate, select, back |
| Tab, Shift+Tab | Next, previous |
| H, B | Apps, A2 bypass |
| R | Reboot the preview and keep the simulated saved preset |
| C | Compile board firmware with the selected toolchain |
| Q | Close the preview |

Build prints a fresh output directory under the OS temporary directory.
Copy binaries you want to retain before clearing temporary files.
For ESP32-S3 use an activated ESP-IDF 5.5.2 environment. A2 selects
sdkconfig.defaults plus sdkconfig.a2. The generic esp32s3 profile uses
sdkconfig.defaults only. Both are offline. Use the [A2 guide](esp32s3/A2.md)
for the 32 MB octal flash profile and UART requirements.

Flash is a separate command. It compiles again before writing, requires
the exact port and replaces firmware on the selected board. For example,
only after checking that COM8 is the intended A2 service UART, run

```sh
npm run studio -- --embedded flash a2 COM8 --confirm-flash
```

On Linux substitute the actual port such as /dev/ttyACM0. There is no
automatic port selection, reset on save, or upload after a failed compile.

## E8 · Pico 2 and Nucleo-F411RE

Install Arduino CLI and the matching core. In the Arduino board manager
configure the relevant index or pass it to the CLI as shown.

```sh
arduino-cli core update-index --additional-urls https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
arduino-cli core install rp2040:rp2040@4.6.1 --additional-urls https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
npm run studio -- --embedded build rp2350

arduino-cli core update-index --additional-urls https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json
arduino-cli core install STMicroelectronics:stm32@2.10.1 --additional-urls https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json
npm run studio -- --embedded build stm32
```

The ARM ports run the shared native shell with an ST7789 320×240 display,
eight active-low switches, 16-color CP437 rendering, EEPROM-backed presets
and the visual tempo app. They are controls-only builds. I2S effects,
relay switching and radio services remain ESP32-S3 features.

| Signal | Pico 2 (RP2350) | Nucleo-F411RE |
| --- | --- | --- |
| SPI MOSI / SCLK | GP19 / GP18 | D11 / D13 |
| CS / DC / reset | GP17 / GP20 / GP21 | D10 / A0 / A1 |
| Up / Down / Left / Right | GP2–GP5 | D2–D5 |
| Select / Back / Next / Previous | GP6–GP9 | D6–D9 |

Use a compatible 3.3 V logic panel with zero offset. Connect each switch
between its input and common ground. Use the board core's upload tools
and drivers. A first Pico upload can require BOOTSEL and the generated UF2.
Only attach the intended target when using the Nucleo ST-LINK uploader.
Bench check rotation, colors, every key, preset recall across power loss
and the 900 ms Next hold before relying on a new board.

## UI diagnostics

Hold Next for Apps, then Right for a snapshot. Select clears it. Back
returns to Apps. Values follow the active shell across app changes.
Paints count steps that transmitted cells, including full app switches.
Cells count 8×16 character cells, not SPI bytes. Last and peak microseconds
measure elapsed UI handling plus synchronous display work after input wait.
The initial boot frame and diagnostic display updates are excluded.
Shell bytes is sizeof(taf_shell), excluding driver buffers, stack, DSP and
heap. Counters wrap at 32 bits. Preview timing excludes terminal output.
Use the separate I2S UART counters for audio deadlines.

## E9 · A2 firmware updates and rollback

The optional **a2-update** profile adds a factory image and two alternating
app slots to the offline 32 MB A2 configuration. Standard a2, radio, Pico
and STM32 builds keep their existing flash layouts. Use an activated ESP-IDF
5.5.2 environment with pyserial. The updater accepts a local service UART
connection only. Keep physical access controlled. SHA-256 checks transfer
integrity. It provides no publisher authentication. Only use trusted firmware.

### Commission once

Back up flash and saved settings first. Verify the target is the A2 N32R16V
and identify its 3.3 V service UART. The following example uses COM8.
The first flash replaces the bootloader, partition table and factory app.
This migration itself has no automatic rollback. Keep the original backup
for recovery. Do not use a factory flash for routine updates.

```sh
npm run studio -- --embedded flash a2-update COM8 --confirm-flash
```

Power cycle normally and check the screen, controls, effects and footswitch.
This profile retains the standard NVS region. Each app slot is 2 MiB.
Keep the recovery bootloader, factory application and partition map fixed
between updates. Keep all preset schemas backward compatible.

### Update an installed board

1. Run `npm run studio -- --embedded build a2-update`. Use the printed output
   directory and locate taf_a2_update.bin. This is an app image, not a merged
   flash file. Close the serial monitor.
2. Hold Up and Select during reset for at least one second. Release both
   when the LCD says UART update ready. The audio task stays stopped.
3. Within 90 seconds, send the image using the real path in place of IMAGE.

```sh
npm run studio -- --embedded update a2-update COM8 IMAGE --confirm-update
```

4. Studio sends 512-byte blocks at 115200 baud. The device checks the image,
   project name and digest before changing the boot selection. Back cancels
   during transfer. A failed transfer leaves the current image selected.
5. On trial boot the relay stays in bypass. After 750 consecutive stereo
   transfers, release and press Select to keep the image. Confirm within
   30 seconds of the trial screen. Back or a timeout requests rollback.
   A reset before confirmation also invokes ESP-IDF bootloader rollback.
   A hung trial may require a manual reset. The transfer check cannot detect
   analog faults. Test with an instrument after confirmation.

### Return to a previous image

Hold Down and Select for one second at reset, then release. The updater
requests the previous bootable image using ESP-IDF, including the factory
fallback when available. This is a one-step recovery path. A later update
can overwrite the inactive slot. If no previous image passes validation,
recover using the backed-up flash and the service UART. The automatic
rollback applies only to a pending trial. Verify an actual power cycle,
rejected trial, successful trial and manual rollback on a test device.

## E10 · Shared JSX pedalboard

[examples/panel/app.jsx](../examples/panel/app.jsx) is the editable application.
The compiler reads this file as a literal JSX tree using the TypeScript parser.
It validates the tree without running user expressions, then generates both
the desktop TAF view and the native C view and key handlers. The original TAF
runtime handles desktop layout, focus, pointer events and terminal output.
The embedded runtime handles display transfers, NVS, the relay and I2S audio.

From the checkout with dependencies installed, run any of these commands.

| Command | Result |
| --- | --- |
| `npm run build:panel` | Generate both targets without starting them |
| `npm run pedalboard` | Build and run the desktop app |
| `npm run studio -- --embedded preview a2` | Live C preview with the A2 status line |
| `npm run studio -- --embedded build a2` | Compile A2 firmware in the activated ESP-IDF environment |
| `npm run check:jsx` | Check generated files for drift without overwriting them |
| `node embedded/check-compiler.mjs` | Compare desktop and native frames including an edited JSX fixture |

The desktop app is a control simulator. Use arrows to move and adjust,
Enter to toggle or resume, B for bypass, Escape to pause or reset, and
Q to quit. The Studio gallery and tethered demo retain Escape to exit.
Saved presets on a physical board override JSX level and switch defaults.
Reset live settings to see new defaults. The launcher stays native.

### Supported JSX

Use one default export containing a Pedalboard with these children in order.

* Heading and Status supply titles and hardware-specific captions.
* Three Pedal elements bind to the boost, echo and reverb DSP slots in that
  order. Set a unique ASCII label of up to seven cells, an integer level
  from 0 to 5, a boolean enabled flag and an absolute panel row.
* Readout and Help set text, color and row. Pedal, Readout and Help rows
  must increase within rows 3 through 13. Packed color is background × 16
  plus foreground. Small desktop layouts compact the rows automatically.
* Controls maps arrows to previous, next, decrease and increase. Paused
  declares resume and reset. The compiler reserves the physical bypass key.

For example, change the first pedal's label to Gain and level to 3.
The default becomes 60% on both builds while its DSP slot stays boost.
Other JSX components, arbitrary JS expressions, spreads and new DSP slots
are outside this compiler's scope. Errors include source line and column.

Commit the generated examples/panel/app.js and
embedded/esp32s3/main/pedal_program.h with the source. Both carry the same
source digest. A standalone IDF export can use the generated header without
Node. Only the native adapters and the generated C run on the board.

## E11 · Portable JSX apps

Write a default component in examples/portable using a lowercase filename,
for example practice.jsx. Run `npm run build:portable` to compile all of
them, then `npm run portable -- practice` to launch one on the desktop.
Use `npm run studio -- --embedded preview a2` for the native simulation.
Press H, move down to the app and press Enter. Saving a JSX file restarts
the preview. Build firmware with `npm run studio -- --embedded build a2`.
The boot app remains the pedalboard. On the device, hold Next to open Apps.
The list scrolls in groups of five. Back returns to the list and the A2
footswitch toggles bypass and returns to the pedal from any portable app.

Try the [sound check](../examples/portable/checklist.jsx) and
[scorekeeper](../examples/portable/scorekeeper.jsx) with these commands.

```sh
npm run portable -- checklist
npm run portable -- scorekeeper
```

Here is a complete third app.

```jsx
export default function Practice() {
  let minutes = 0;
  return (
    <layer title="Practice">
      <text y={2} fg={14}>{`Minutes  ${minutes}`}</text>
      <meter y={4} x={5} w={30} max={30} value={minutes} fg={10} />
      <button id="add" y={7} onActivate={() => minutes = minutes + 1}
        onLeft={() => minutes = minutes - 1}>Add minute</button>
      <button id="reset" y={9} onActivate={() => minutes = 0}>Reset</button>
    </layer>
  );
}
```

The portable compiler parses this bounded subset without evaluating source.
Desktop output uses TAF runView and native output uses the C app lifecycle.
Each visit starts fresh. The active app has its own state storage separate
from the pedal. Layout is fixed at 40×15. Use a desktop terminal at least
that large. Source order controls focus. Up, Down, Tab and Shift+Tab wrap.
Enter activates, Left and Right run optional handlers, and Q or Escape exits
on desktop. Remote radio input remains limited to the pedal and tempo app.

| Construct | Supported form |
| --- | --- |
| Component | One default function with no parameters. Declare local state and return a layer with a unique title. |
| State | Up to 16 boolean or integer let variables with literal initializers. Integer arithmetic saturates at 0 and 9999. |
| Layout | Nested layer with x, y, w and h relative to its parent. Up to six levels and 32 nonoverlapping widgets. |
| Text | One line of printable ASCII, a conditional label or a template with up to six substitutions. Set align to start, center or end. |
| Button | Full row with unique id, onActivate and optional onLeft and onRight arrow functions. Up to 12 buttons. |
| Meter | Integer value and a positive literal max. The bar saturates at max. |
| Color | Literal fg and bg palette indexes from 0 through 15. |
| Expressions | Local references, literals, +, -, !, comparisons, strict equality, boolean operators and ternaries. Boolean addition counts completed tasks. |
| Actions | One assignment or a block with up to 16 sequential assignments. |

The compiler rejects unsupported syntax with the source location. Imports,
arbitrary calls and unrestricted promises require porting. See E12 for hooks, lists and timers.
New app names use lowercase letters, digits and hyphens. The firmware registry
contains 1 to 16 apps sorted by filename. Commit the generated .js siblings
and embedded/esp32s3/main/portable_apps.h. When removing a source, also remove
its generated .js file and rebuild. The source registry controls installation.
Run `npm run check:jsx` to check for drift and `node embedded/check-portable.mjs`
to compare desktop and native cells and exercise invalid inputs.

## E12 · Dynamic lists, hooks and async handlers

Run `npm run portable -- setlist` or select **Set list** in the A2 launcher.
Use Left and Right to select a song number, then Enter to append it.
Move down and press Enter to start a one-second countdown. You can keep
editing the queue while it runs. The countdown advances the queue without
playing audio. See [the shared component](../examples/portable/setlist.jsx).

Declare hooks before the return, without imports. Both targets use one
instance per mount. Reads observe the latest value, including after a delay.

- `const [n, setN] = useState(0)` reserves a boolean or integer slot.
  Call the setter with a value of the same type. Writes take effect in order.
- `const queue = useList([3, 7], 5)` reserves five integer entries.
  Use `push(n)`, `shift()`, `pop()` or `clear()`. A full push and empty
  removals do nothing. Up to four lists of 1–12 entries fit per app.
  Each length uses one of the 16 state slots.
- `{queue.map((item, i) => <text>{item}</text>)}` draws consecutive rows.
  The optional index starts at zero. Layout reserves the full capacity,
  counting each row toward the widget limit. Unused rows disappear.
- `useEffect(() => setN(queue.length), [queue.length])` runs on mount
  and when a listed scalar or length changes after an action or continuation.
  An empty array runs once. Declare up to eight effects after all state.
  Effects run in source order and cannot write their own or earlier
  dependencies. This prevents feedback loops.
- An async effect or button can include one `await delay(250)` with a
  literal 1–60000 ms duration and at least one action afterward. Each
  async site owns one of eight timers. Repeating it replaces its pending
  continuation. Exit cancels all timers. No blocking sleep or native heap
  allocation is required. Network requests, arbitrary promises and user
  cleanup callbacks are outside this subset.

Use `node embedded/check-portable.mjs` to compare complete frames with
controlled clocks, including rapid restarts, empty lists and leaving mid-delay.

## E13 · Local requests and promises

Run `node embedded/tempo-server.mjs 137` in one terminal. In a second,
run `npm run portable -- tempo` and select **Get tempo**. Stop the server
and try again to see the failure state. **Use 120 BPM** works offline.
[Tempo sync](../examples/portable/tempo.jsx) displays the value locally
and leaves pedalboard audio settings alone.

For a physical board use the **a2-radio** profile. Join the TAF-Panel
access point on a companion computer, check that its interface has
192.168.4.2 and run `node embedded/tempo-server.mjs 137 --a2`. Launch
**Tempo sync** on the board. The sample binds only that interface.
Desktop requests use 127.0.0.1. Both use port 8787. Offline builds and
the Studio simulator report error 0 for requests. Local promises still run.

```jsx
<button id="read" y={5} onActivate={async () => {
  const tempo = await fetchInt("/tempo").catch(() => 120);
  setBpm(tempo);
}}>Read tempo</button>
```

- Use one asynchronous operation per button handler or effect. Choose
  `Promise.resolve(n)`, `Promise.reject(n)` or `fetchInt("/path")`.
  Values and error codes are integers in 0–9999. The direct const binding
  requires an integer fallback callback for requests and rejections.
- For separate branches use `.then(value => …).catch(code => …)` and
  optional `.finally(() => …)`. These callbacks perform synchronous state
  actions. End the handler with the chain, or await it before more actions.
  The eight async sites per app include delays and up to two HTTP sites.
  Repeating a site replaces its previous operation. Leaving cancels requests.
- Requests use plain local HTTP GET with a three-second deadline. Use
  literal paths up to 80 characters with slash-separated letters, digits,
  underscores or hyphens. Return status 200 and one to four decimal
  digits with Content-Length, no compression, no newline and no chunking.
  Keep the response within 1023 bytes including headers for the board.
  Non-200 responses reject with the HTTP status. Other failures report 0.
  Redirects are never followed.
- Use only trusted local companions and non-sensitive data. The device
  uses nonblocking sockets from the UI loop. No DNS, internet gateway,
  arbitrary URLs, request bodies, JS promise constructors or nested async
  callbacks are supported.

## E14 · HTTPS and JSON

Run `npm run portable -- watch` and select **Refresh from GitHub**.
[Repository watch](../examples/portable/watch.jsx) reads one public field
on demand. It sends no API tokens. Run `node embedded/check-internet.mjs`
to try GitHub and a JSONPlaceholder test record without a terminal. The hosted smoke test is
optional because rate limits and outages are outside the build's control.

```jsx
<button id="read" y={5} onActivate={async () => {
  const stars = await fetchJSON("https://api.github.com/repos/lowtolerance/TAF",
    "stargazers_count").catch(() => 0);
  setStars(stars);
}}>Refresh</button>
```

- Supply a literal HTTPS URL using a lowercase DNS name and default port.
  The compiler accepts up to 256 characters. Only include public data.
  URLs are compiled into the app. Review endpoints before running JSX.
- Select a single JSON field with up to 12 dotted components, at most
  128 characters total. For example `results.0.count` selects the first
  array entry's count. Integers 0–9999 and booleans (1 or 0) fit the state
  model. Strings, fractions, missing values and objects reject.
- HTTP 200 requires an uncompressed UTF-8 JSON or +json body up to
  16 KiB and 12 container levels. Other HTTP statuses reject with their
  status code. Offline, TLS, timeout and data errors reject with 0.
  Redirects are disabled. Use the E13 promise forms and slot limits.
- The HTTPS deadline is 12 seconds. The radio uses one worker and two
  replaceable request slots. Exit and replacement invalidate stale results.
  An in-flight socket operation may finish after cancellation. The UI
  does not wait for DNS, TLS or parsing.

### Configure a radio board

The standard A2, updater, ARM and Studio simulator profiles remain offline.
Use an ESP-IDF 5.5.2 shell in `embedded/esp32s3` for a fresh A2 radio build.
The radio profile has its own partition table. Back up existing device data
before changing profiles. Never mix radio and updater partition images.

```sh
idf.py -B build-radio -DIDF_TARGET=esp32s3 -DSDKCONFIG=sdkconfig.radio.local -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.a2;sdkconfig.radio" build
idf.py -B build-radio -p PORT flash
python wifi.py --port PORT
```

Replace PORT with the board's serial port. The helper prompts for a
2.4 GHz WPA2 or stronger network's SSID (1–31 bytes) and passphrase
(8–63 bytes). It replaces only the named taf_net partition on a flashed
radio board. The temporary files and on-board credentials are plaintext.
Use a trusted computer and a test network. The helper removes temporary
files on exit. To check image generation without a board, use
`python wifi.py --check`. No credentials are built into the firmware.

Restart the board. Allow time for DHCP and clock synchronization via
pool.ntp.org before refreshing. Keep the upstream network separate from
the panel's 192.168.4.0/24 access point. Without provisioning, the local
access point still supports E13. The radio profiles use the ESP certificate
bundle and certificate date checks. Real hardware needs separate checks
for Wi-Fi association, clock sync, TLS heap use and audio timing.

## E15 · JSON documents in JSX

Run `npm run portable -- forecast` and choose **Refresh** for the
[Virginia Beach forecast](../examples/portable/forecast.jsx). The same
JSX runs on a provisioned E14 radio board. Weather data comes from
[Open-Meteo](https://open-meteo.com/). The city is fixed in the example.

Declare one `const report = useJSON()` before the component return. Pass
the hook as the second argument to `fetchJSON(url, report)`. The compiler
collects the paths your JSX reads and allocates room for those fields.
The request resolves with 1 after all selected values are available.
The E14 string selector still returns an integer or boolean directly.

For a document containing an array of objects, a list can look like this.

```jsx
<layer y={2} h={3}>
  {report.products.slice(0, 3).map((product, i) =>
    <text>{`${i + 1}. ${jsonText(product.title, 18)} $${jsonDecimal(product.price, 2)}`}</text>)}
</layer>
```

- Access object properties with dots or literal keys like
  `report["daily-high"]`. Array indexes are nonnegative integer literals.
  Pass the hook itself to read a root string, number or array.
- `jsonText(path, width)` clips strings to 1–40 cells. Printable ASCII
  survives unchanged. Each control or non-ASCII UTF-16 unit becomes
  a question mark so it cannot issue terminal commands.
- `jsonDecimal(path, places)` produces signed display text with 0–4
  fractional places. Magnitudes round to nearest after binary floating
  point scaling, ties away from zero. A result outside ±9999.9999 rejects.
  A rounded zero has no negative sign. This is display formatting, not a
  general floating point arithmetic or currency type.
- `jsonCount(path)` returns an integer array length capped at 9999.
  `.slice(0, limit).map(...)` reserves 1–12 text rows. A short array
  leaves unused rows blank. Additional elements are ignored.
- One document request site per app can select 24 distinct fields,
  counting array lengths and expanded rows. Each path has at most 12
  components and 128 characters. The E14 transport limits still apply.
  Fields are blank and counts zero before the first successful load.
  Missing, null, wrong-type or out-of-range values in visible rows reject
  with code 0. Failed refreshes preserve the previous document.

Native firmware validates and extracts the fields on the HTTPS worker.
Only a complete current result reaches the display. The retained field
buffer occupies 984 bytes per shell. No full JSON tree lives in the UI.
Use `node embedded/check-portable.mjs` to compare native and desktop
frames and run the local HTTPS fixtures.

## E16 · Decimal arithmetic and strings

Run `npm run portable -- delay` or select **Delay calculator** on A2.
Left and Right adjust the tempo in 0.5 BPM steps. Enter on the tempo
button resets it to 120 BPM. Switch subdivision changes the calculated
delay from a quarter note (500 ms at 120 BPM) to a dotted eighth (375 ms).
The [calculator](../examples/portable/delay.jsx) leaves audio settings alone.

### Decimal values

Declare `const [bpm, setBpm] = useState(decimal(120))` or `let rate = 0.75`.
Decimal literals may contain up to four digits on either side of the point.
Use `decimal(n)` to promote an integer before an operation. Integer-only
expressions retain their previous rules. With a decimal operand, use
`+`, `-`, `*`, `/`, unary minus, comparisons and conditional expressions.
For example, `(6000.0 / bpm * 10).toFixed(2)` displays milliseconds.

Both targets store ten-thousandths. Each operation rounds to the nearest
ten-thousandth with ties away from zero and clamps to ±9999.9999.
Division by zero yields zero. Check the denominator first when zero
would be misleading. A decimal in a label shows four places by default.
Use `.toFixed(0)` through `.toFixed(4)` to format a value as text.
A rounded zero has no minus sign.

Use `jsonNumber(report.current.temperature_2m)` for arithmetic on E15
data. It reads a signed field rounded to four places and returns zero
before the first successful refresh. The [forecast](../examples/portable/forecast.jsx)
uses it to convert Fahrenheit to Celsius and formats the time zone name.

### Strings

Initialize up to four of the 16 state slots with printable ASCII strings.
String state works with let, useState and useEffect. String comparisons
use case-sensitive ASCII order. Each operation returns a new value.

- Join two strings with `+`. Use `.length`, `.trim()`, `.toUpperCase()`
  and `.toLowerCase()` for sizing and normalization.
- `.slice(start, end)` takes literal offsets 0–40. The end is exclusive
  and optional. Use `.slice(0, 16)` to reserve 16 cells in a larger label.
- Search with `.includes(text)`, `.startsWith(text)` or `.endsWith(text)`.
  `.replace(find, replacement)` replaces the first literal match.
  Replacement text is literal, including dollar signs.
- Joins and replacements keep the first 40 cells. A state string reserves
  40 cells unless sliced. Combine strings and numbers in a template.
  JSON text still uses the E15 printable ASCII conversion.

Run `node embedded/check-portable.mjs` to compare desktop and native
frames, including saturation, division by zero, signed rounding, text edits,
unchanged effect dependencies, API refreshes and bypass.

## E17 · Unicode and longer strings

Run `npm run portable -- notes` or choose **Set notes** on A2. The
[example](../examples/portable/notes.jsx) holds a rehearsal note in a
single state variable. Select Uppercase or Append Écho to edit it.

```jsx
const [note, setNote] = useState("Café — start clean. Bring in the delay on verse two.");
// Inside the returned layer
<text y={2} h={4} align="start">{note}</text>
```

The following rules supersede the E11–E16 text limits.

- Each string holds **160 UTF-8 bytes**. That fits 160 ASCII characters,
  80 two-byte accents or 40 four-byte emoji. Oversized source literals
  are rejected. Joins, replacements and JSON reads retain the longest
  complete prefix that fits. State and JSON preserve Unicode until display.
- `.length` and `.slice(start, end)` count Unicode code points. Offsets
  and `jsonText` widths can be 0–160 and 1–160 respectively. Source
  literals normalize to NFC. Search and comparisons use exact scalar
  sequences. Trim removes ASCII spaces. Case conversion covers ASCII and
  simple pairs in Latin-1, Greek and Cyrillic. There is no locale-specific
  mapping, grapheme segmentation or bidirectional shaping.
- `h` reserves consecutive rows. Text wraps at cell boundaries, with
  double-width glyphs moving intact to the next row. Unused rows remain
  blank. Extra content clips at the last reserved row. Use `.slice()`
  to show sections. Mapped items still take one row each.
- Desktop keeps Unicode. The native panel maps the final display text
  through TAF's CP437 font and punctuation fallbacks. Unsupported glyphs
  show a question mark, followed by a space for a wide glyph. Zero-width
  marks take no additional cells. Launcher titles use the panel font.
  Control characters and bidi overrides are rejected in source and
  replaced with a question mark in JSON text.
- Four current strings and their effect snapshots occupy 1,288 bytes.
  The 24 JSON slots occupy 3,864 bytes per shell. The radio queues and
  worker also reserve space for larger replies. Rebuild with the updated
  ESP-IDF defaults for an 8 KiB main task stack.

Run `node embedded/check-portable.mjs` for desktop/native cell comparisons,
UTF-8 boundary cases and raw versus escaped JSON strings.
