import type { JSX } from '@lowtolerance/taf/jsx-runtime';
import type { JSX as DevJSX } from '@lowtolerance/taf/jsx-dev-runtime';
import { Screen, BOLD, rgb, type ScreenSnapshot } from '@lowtolerance/taf/term/screen';
import { draw } from '@lowtolerance/taf/ui/draw';

const props: JSX.IntrinsicElements['text'] = { align: 'start', fg: 0 };
const text: DevJSX.Element = <text {...props}>OK</text>;

const stage = new Screen(8, 2);
stage.put(0, 0, 'Demo', { fg: (i, x) => rgb(i, x, 255), at: BOLD });
const frame: ScreenSnapshot = stage.snapshot();
const screen = new Screen();
draw(screen, <box kind="double">{text}<surface y={1} frame={frame} /></box>, { w: 10, h: 5 });
stage.restore(frame);
const output: string = screen.render({ encoding: 'utf8', color: 'truecolor' });

// @ts-expect-error A snapshot has no writable Screen.set method.
draw(frame, text);
// @ts-expect-error A glyph grid alone lacks the other cell channels.
const incomplete = <surface frame={{cols: 1, rows: 1, ch: ['X']}} />;

// @ts-expect-error Missing snapshot.
const missing = <surface />;
// @ts-expect-error A surface is a leaf.
const children = <surface frame={{cols:1, rows:1, ch:[' '], fg:[7], bg:[0], at:[0]}}>{text}</surface>;
// @ts-expect-error Terminal text uses numeric colors.
const color = <text fg="red" />;
// @ts-expect-error No HTML tags.
const tag = <div />;
// @ts-expect-error No implicit async rendering.
const asyncView = <AsyncView />;
async function AsyncView() { return text; }
