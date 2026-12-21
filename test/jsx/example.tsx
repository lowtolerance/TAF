import { createElement, Fragment, type Frame, type TextProps } from '@lowtolerance/taf';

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

function Broken(): never { throw new Error('broken'); }
export const invalid = () => <Broken />;
