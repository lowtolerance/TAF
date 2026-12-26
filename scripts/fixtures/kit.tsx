// External JSX consumer with only the TypeScript ES library.
import { Column, Text, Surface, createView, type SurfaceDragEvent } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import { createReader, DocumentView, MenuBar, createMenuBar, TreeView, createTreeView,
  ActionStrip, RailPane, SplitPane } from '@lowtolerance/taf-kit';

const screen = new Screen(40,12);
const commands = createCommands([{id:'page.home',label:'Home',run() { width = 12; }}]);
const bar = createMenuBar([{label:'Page',commands}], {shortcut:'f9'});
const index = createTreeView([{id:'intro',label:'Intro',children:()=>[{id:'one',label:'First'}]}]);
const reader = createReader([{id:'note',text:'Hello from JSX'}]);
let width = 12;
const view = createView({pointer:true,initialFocus:'index',onKey(e) { bar.onKey(e); }});
function draw() {
  screen.clear();
  view.draw(screen,
    <Column>
      <MenuBar id="menu" bar={bar} />
      <SplitPane id="width" w={40} h={10} size={width} onResize={n => { width = n; }}>
        <TreeView id="index" tree={index} grow={1} />
        {({w,h}) => <DocumentView id="note" w={w} h={h} reader={reader} wrap="word" />}
      </SplitPane>
      <Text>F9 Menu</Text>
    </Column>);
}
draw();
if (!view.dragEnabled || !renderPlain(view.describe()).includes('Hello from JSX'))
  throw Error('Packed kit failed to mount');
await view.dispatch({name:'right'});
draw();
if (!screen.ch.join('').includes('First')) throw Error('Tree did not load');
for (const [action,col] of [['press',12],['move',14],['release',17]] as const) {
  await view.dispatchPointer({kind:'pointer',action,col,row:2,button:0,revision:view.revision,
    deltaRows:0,ctrl:false,alt:false,shift:false});
  draw();
}
if (width !== 17 || view.focused !== 'width') throw Error('Drag did not resize the packed kit');
for (const name of ['f9','enter']) {
  await view.dispatch({name});
  draw();
}
if (Number(width) !== 12 || view.focused !== 'width') throw Error('Menu action or focus failed');

const compact = createView({initialFocus:'actions'});
compact.draw(screen,
  <Column>
    <ActionStrip id="actions" commands={commands} keep={['page.home']} onMore={() => {}} />
    <RailPane id="resize" w={40} h={11} size={12} open minMain={20} minRail={10}
      onResize={n => { width = n; }}>
      {({w,paired}) => <Text>{paired ? 'Main '+w : 'Only'}</Text>}
      {({w}) => <Text>Rail {w}</Text>}
    </RailPane>
  </Column>);
if (compact.focused !== 'actions/page.home' || !screen.ch.join('').includes('Rail 12'))
  throw Error('Packed strip or rail failed to mount');

export function checkTypes() {
  const trace = (e:SurfaceDragEvent) => e.previousCol + e.previousRow;
  const s = <Surface id="draw" frame={screen} onDrag={e => { trace(e); }} />;
  // @ts-expect-error A split needs two panes.
  const split = <SplitPane id="a" w={40} h={12} size={8} onResize={() => {}}>{s}</SplitPane>;
  // @ts-expect-error Button motion does not broaden click and wheel callbacks.
  const click = <Surface id="a" frame={screen} onPointer={e => { trace(e); }} />;
  return [split,click];
}
