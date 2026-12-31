import { interfaceTheme, Button, Column, Panel, Row, runView, themes, Timeline } from '@lowtolerance/taf';

const spec = {
  id:'presence',
  tracks:[
    {target:'friends', transition:'wipe', durationMs:240},
    {target:'online', property:'x', from:-4, to:0, atMs:120, durationMs:160, easing:'easeOut'},
  ],
};

function Friend({width, handle, present, activity, id}) {
  const wide = width >= 48;
  return <Row h={1}>
    <text id={id} w={wide ? 14 : width-12} fg={present ? 15 : 7}>
      {present ? '  ■ ' : '  · '}{handle}
    </text>
    <text w={10} fg={present ? 10 : 7}>{present ? 'Online' : 'Offline'}</text>
    {wide && <text fg={7}>{activity}</text>}
  </Row>;
}

function FriendsPanel({width, online, revision}) {
  return <Timeline spec={spec} revision={revision}>
    <Panel id="friends" title="Friends" kind="single" h={7}>
      <Column y={1}>
        <Friend width={width} id="online" handle="Finch" present={online}
          activity={online ? 'Reading messages' : 'Just signed off'} />
        <Friend width={width} handle="Kestrel" present activity="DCC, floor 3" />
        <Friend width={width} handle="Static" present={false} activity="Last seen yesterday" />
      </Column>
    </Panel>
  </Timeline>;
}

export default function friends(ui, {now} = {}) {
  let online = true, revision = 0;
  function toggle() {
    online = !online;
    revision++;
  }

  return runView(ui, ({cols, rows, motion}) => {
    if (cols < 36 || rows < 12)
      return <text overflow="clip">Resize to 36x12 or Q to quit</text>;
    const width = Math.min(cols, 60);
    return <Column theme={interfaceTheme(ui.capabilities)} center w={width} h={12}>
      <Row h={2}>
        <text fg={14}>{' ░▒▓ NIGHTLINE'}</text>
        <text grow={1} align="end" fg={15}>{online ? 2 : 1}{' of 3 online '}</text>
      </Row>
      <FriendsPanel width={width} online={online} revision={revision} />
      {/* Keep input outside the animated region so it remains usable mid-wipe. */}
      <Row h={2} justify="center">
        <Button id="toggle" h={1} onActivate={toggle}>Enter  Toggle Finch</Button>
      </Row>
      <text align="center" fg={14}>R Replay  M Motion {motion.mode}  Q Quit</text>
    </Column>;
  }, {
    now, pointer:true, theme:themes.ocean,
    onKey({key}, {motion, exit}) {
      const ch = key.ch?.toLowerCase();
      if (key.name === 'escape' || ch === 'q') return exit();
      if (ch === 'r') revision++;
      if (ch === 'm') motion.setMode({full:'reduced', reduced:'off', off:'full'}[motion.mode]);
    },
  });
}
