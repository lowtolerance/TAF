import { createElement, Fragment, Timeline, type Frame, type TextProps } from '@lowtolerance/taf';
import { createPanels, panelTree } from '@lowtolerance/taf/ui/panels';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { CommandMenu } from '@lowtolerance/taf/ui/command-menu';

const Title = ({ name }: { name: string }) => <text>{name}</text>;

export const sample = () => <><Title name="Signal" /><text>{0}</text></>;
export const spread = (props: TextProps) => <text {...props} key="b">Two</text>;
export const earlyKey = (props: TextProps) => <text key="a" {...props}>One</text>;
export const tile = () => <box w={6} h={3} kind="single"><text>Hi</text></box>;
export const picture = (frame: Frame) => (
  <Fragment>
    <box title="Window" titleStyle={{fg: 0}} fillInside={false}>
      <text align="end" x={1} y={0} fg={10} bg={0} at={1}>Ready</text>
      <surface frame={frame} />
    </box>
  </Fragment>
);
export const plain = () => createElement(Title, { name: 'Signal', key: 0 });

export const canvas = (frame: Frame, choose: (col: number, row: number) => void) =>
  <box w={9} h={5}>
    <surface id="map" frame={frame} focusable
      onPointer={e => { if (e.action === 'click') choose(e.col,e.row); }}
      onKey={({key}) => { if (key.name === 'enter') choose(0,0); }} />
  </box>;

export function lobby(join: () => void) {
  const group = createPanels([{id:'friends', label:'Friends', lines:['Finch']}]);
  const commands = createCommands([{id:'friends.join', key:'j', label:'Join', run:join}]);
  return <column>
    <Timeline spec={{id:'arrival', tracks:[{target:'friends', transition:'wipe', durationMs:200}]}}>
      {panelTree(group.snapshot()[0], {h:3})}
    </Timeline>
    <CommandMenu id="actions" accessibleLabel="Friend actions" commands={commands} h={1} />
  </column>;
}

function Broken(): never { throw new Error('broken'); }
export const invalid = () => <Broken />;
