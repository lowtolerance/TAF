import type { JSX } from '@lowtolerance/taf/jsx-runtime';
import type { JSX as DevJSX } from '@lowtolerance/taf/jsx-dev-runtime';
import type { SurfacePointerEvent } from '@lowtolerance/taf/ui/node';
import { Screen, BOLD, rgb, type ScreenSnapshot } from '@lowtolerance/taf/term/screen';
import { draw } from '@lowtolerance/taf/ui/draw';

const props: JSX.IntrinsicElements['text'] = { align: 'start', fg: 0 };
const text: DevJSX.Element = <text {...props}>OK</text>;

const stage = new Screen(8, 2);
stage.put(0, 0, 'Demo', { fg: (i, x) => rgb(i, x, 255), at: BOLD });
const frame: ScreenSnapshot = stage.snapshot();
const map = <surface frame={frame} onPointer={async e => {
  const event: SurfacePointerEvent = e;
  if (e.action === 'wheel') {
    const delta: -1 | 1 = e.deltaRows;
    const none: null = e.button;
    return false;
  }
  const primary: 0 = e.button;
  const zero: 0 = e.deltaRows;
  // @ts-expect-error Surface coordinates are numeric and read-only.
  e.col = 1;
  return true;
}} />;
// @ts-expect-error Only a surface has a local pointer handler.
const notSurface = <text onPointer={() => {}}>Text</text>;
// @ts-expect-error Pointer callbacks cannot return coordinates.
const badPointer = <surface frame={frame} onPointer={e => e.row} />;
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

import { Column, Row, Panel, Input, List, Menu, Button, Tabs, Checkbox, Progress, Status,
  createView, createElement, runView, confirm, type ViewHost } from '@lowtolerance/taf';

const controller = createView({initialFocus:'edit'});
declare const hasMouse: boolean;
createView({pointer:hasMouse});
// @ts-expect-error A keyboard-only view has no pointer reader.
createView({pointer:false}).dispatchPointer;
const widgetTree = <Panel center title="Test">
  <Column padding={1} gap={1} onKeyCapture={e => e.stopPropagation()}>
    <Tabs items={['A', 'B']} />
    <Row align="center" justify="end">
      <Input id="edit" grow={1} maxLength={32} onChange={e => { e.value.toUpperCase(); }} />
      <Checkbox onChange={e => { const checked: boolean = e.value; }}>Open</Checkbox>
    </Row>
    <List items={['abc']} grow={1} onActivate={e => { e.value.toFixed(); }} />
    <Menu items={[{label:'start', action:async e => { e.value.toFixed(); }}]} />
    <Button onActivate={async () => {}}>Go</Button>
    <Progress value={0.5} />
    <Status align="end">Ready</Status>
  </Column>
</Panel>;
controller.draw(screen, widgetTree);
controller.draw(screen, createElement(Input, {onActivate:e => { e.value.toLowerCase(); }}));
const keyResult: Promise<boolean> = controller.dispatch({name:'tab'});
declare const host: ViewHost;
const answer: Promise<boolean> = runView<boolean>(host, ({exit}) =>
  <button onActivate={async () => exit(await confirm(host, 'Accept?'))}>OK</button>);
let refresh: () => void;
runView(host, ({invalidate}) => {
  refresh = invalidate;
  return <text>Watching</text>;
}, {tickMs:1000});
// @ts-expect-error idle refresh intervals are in milliseconds
runView(host, () => 'Watching', {tickMs:'1s'});
// @ts-expect-error Input is a leaf.
const nestedInput = <input>Invalid</input>;
// @ts-expect-error A list needs items.
const noItems = <list />;
// @ts-expect-error Checkbox values are boolean.
const wrongChange = <checkbox onChange={e => { e.value.toUpperCase(); }} />;

import { Form, FormError, Table, Editor, themes, createTheme, type TableSort } from '@lowtolerance/taf';
const palette = createTheme({focus:{fg:0,bg:12}}, themes.ocean);
const records = <Form theme={palette} onSubmit={({values}) => { String(values.name) }}
                       onInvalid={({errors}) => { errors.name.toUpperCase() }}>
  <input name="name" required validate={s => s.length > 9 ? 'Too long' : null} />
  <Editor name="notes" validate={async s => s.includes('!') ? 'Too loud' : undefined} />
  <FormError name="name" />
  <Table columns={['Title', {label:'Score', align:'end'}]} rows={[['Valid', 5]]}
         onSort={e => { const sort: TableSort | null = e.value }} />
  <button reset>Reset</button><button submit>Save</button>
</Form>;
createView({theme:themes.amber}).draw(screen, records);
createElement(Table, {columns:[{label:'Name',key:'name'}],rows:[{name:'x'}]});
createElement(Editor, {readOnly:true, value:'line 1\nline 2'});
// @ts-expect-error A table needs columns and rows.
const incompleteTable = <table rows={[]} />;
// @ts-expect-error Editors never retain password history.
const maskedEditor = <editor password />;
// @ts-expect-error Invalid theme role.
const badTheme = createTheme({link:{fg:3}});
// @ts-expect-error A form error is a leaf.
const hasChildren = <formError>Oh</formError>;
// @ts-expect-error A validator returns text or nothing.
const invalidRule = <input name="count" validate={() => 3} />;

import { Timeline, createTimeline, type TimelineSpec, type Playback } from '@lowtolerance/taf';
const motionSpec: TimelineSpec = {id:'arrival',tracks:[
  {target:'panel',transition:'wipe',durationMs:250},
  {target:'sprite',property:'frame',from:0,to:1,durationMs:150},
]};
const animated = <Timeline spec={motionSpec} revision={1} onMarker={name => name.toUpperCase()}>
  <Panel id="panel"><surface id="sprite" frame={frame} frames={[frame,frame]} /></Panel>
</Timeline>;
const phase: number = createTimeline(motionSpec).sample()[0].value;
runView(host, ({motion}) => {
  const playback: Playback | undefined = motion.get('arrival');
  return animated;
}, {motion:{mode:'reduced',fps:5},onKey:(_,ctx) => ctx.motion.setMode('off')});
// @ts-expect-error Timelines require a specification.
const badTimeline = <Timeline />;
// @ts-expect-error One channel per track.
createTimeline({id:'mix',tracks:[{target:'a',durationMs:10,property:'x',from:0,to:2,transition:'wipe'}]});
