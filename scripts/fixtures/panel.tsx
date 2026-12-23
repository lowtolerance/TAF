// A UI-only external application, compiled without Node or DOM declarations.
import { Column, createView, type Frame } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createPanels, panelTree, type PanelSnapshot } from '@lowtolerance/taf/ui/panels';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { CommandMenu } from '@lowtolerance/taf/ui/command-menu';

import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics';

const stats = createViewDiagnostics();
if (stats.snapshot().frames !== 0) throw Error('Unexpected initial diagnostics');

function Indicator({frame}: {frame: Frame}) {
  return <surface frame={frame} h={1} describe={() => 'Signal ready'} />;
}

const light = new Screen(1,1);
light.put(0,0,'*');
const [station] = createPanels([{id:'station', label:'Station', lines:['Online']}]).snapshot();

function Receiver({panel, commands}: {panel: PanelSnapshot, commands: ReturnType<typeof createCommands>}) {
  return <Column id="receiver" modal>
    {panelTree(panel, {h:3, kind:'double', fg:14, bg:4})}
    <Indicator frame={light.snapshot()} />
    <CommandMenu id="actions" commands={commands} h={2} />
  </Column>;
}

for (const input of ['keyboard','pointer']) {
  const calls: string[] = [];
  const commands = createCommands([
    {id:'radio.scan', label:'Scan', run() { calls.push('scan'); }},
    {id:'radio.save', label:'Save', run() { calls.push('save'); }},
  ]);
  const screen = new Screen(24,6);
  const view = createView({pointer:true});
  const draw = () => view.draw(screen,<Receiver panel={station} commands={commands} />);
  draw();
  const corner = screen.get(0,0);
  if (corner.ch !== '╔' || corner.fg !== 14 || corner.bg !== 4) throw Error('Panel style lost');
  if (screen.get(0,3).ch !== '*' || !view.describe().some(item => item.label === 'Signal ready'))
    throw Error('Missing surface or description');
  if (input === 'pointer') {
    const click = (action:'press'|'release') => view.dispatchPointer({
      kind:'pointer', action, revision:view.revision, col:1, row:5,
      button:0, deltaRows:0, shift:false, ctrl:false, alt:false,
    });
    await click('press');
    draw();
    await click('release');
  } else {
    await view.dispatch({name:'down'});
    draw();
    await view.dispatch({name:'enter'});
  }
  if (view.focused !== 'actions' || calls.join() !== 'save')
    throw Error('Expected exactly one Save command via '+input);
}

export function checkTypes() {
  // @ts-expect-error The snapshot controls the heading.
  panelTree(station,{title:'Replacement'});
  // @ts-expect-error Panel colors are numeric.
  panelTree(station,{fg:'yellow'});
}
