// Post. Synthetic local mail and activity for one visit. No service grants.
import { Button, Column, Container, List, Panel, Status, Text, runView, themes } from '@lowtolerance/taf';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { CommandMenu } from '@lowtolerance/taf/ui/command-menu';
import { ActionStrip, RailPane } from '@lowtolerance/taf-kit';

const mail = [
  ['Kite', 'The last ferry', 'I have two spare seats on the late boat. Meet at the east pier just after the lamps come on.'],
  ['Zero', 'Field recordings', 'The tape is in the library. Side B has the foghorn at dawn, right before the gulls.'],
  ['Maple', 'Spare modem', 'Found the cable behind the desk. Anyone want to try a direct link on Saturday?'],
];
const events = ['Kite signed on', 'New file in Field Notes', 'Reply from Maple'];

export default function post(ui) {
  let dragging = false, selected = 0, activity = 0, open = false, preferred = 35, overlay, leave;
  const close = () => { overlay = undefined; };
  const expand = () => { overlay = 'activity'; };
  const menu = () => { overlay = 'menu'; };
  const toggle = () => { close(); open = !open; };
  const back = () => leave({selected,activity,open,preferred});
  const actions = ['Pin rail','Hide rail'].map(label => createCommands([
    {id:'post.expand', label:'Expand', key:'e', run:expand},
    {id:'post.rail', label, key:'p',run:toggle},
    {id:'post.next', label:'Next letter', key:'n',run:()=>{close(); selected = (selected+1)%mail.length;}},
    {id:'post.back', label:'Back', key:'b', run:back},
  ],{signal:ui.signal}));

  function activityList(id) {
    return <List id={id} accessibleLabel="Activity" selected={activity}
      items={events} grow={1} onChange={({value})=>{ activity = value; }} />;
  }

  return runView(ui,ctx => {
    leave = ctx.exit;
    dragging = Boolean(ctx.drag);
    const {cols,rows,focused,drag} = ctx;
    const commands = actions[Number(open)];
    if (cols < 32 || rows < 10) return <Text wrap="word">Resize to 32x10. Esc returns.</Text>;
    const panelWidth = Math.min(cols,50), panelHeight = Math.min(rows,10);
    const [from,title,body] = mail[selected];
    const modalKey = async event => {
      if (event.key.name === 'escape') {
        event.preventDefault();
        close();
      } else if (overlay === 'menu' && await commands.dispatch(event.key)) event.preventDefault();
    };
    return <>
      <Column>
        <Status fg={0} bg={11}>{' POST  /  '+(selected+1)+' of '+mail.length+'   '+events.length+' updates'}</Status>
        <Container grow={1}>
          {({cols:w,rows:h}) =>
            <RailPane id="width" w={w} h={h} open={open} size={preferred}
              minMain={80} minRail={35} minHeight={7} focused={focused}
              accessibleLabel="Letter width" onResize={n => { preferred = n; }}>
              {({w:width,paired}) => <Column w={width} h={h}>
                <List id="mail" accessibleLabel="Letters" h={mail.length}
                  items={mail.map(([who,subject]) => who.padEnd(8)+subject)}
                  selected={selected} onChange={({value})=>{ selected = value; }} />
                <Status fg={14} bg={1}>{' '+from+' / '+title}</Status>
                <Text grow={1} wrap="word">{body}</Text>
                <Text h={1} fg={11} overflow="clip">
                  {drag ? 'Release to resize. Esc cancels.' :
                    focused === 'width' ? 'Left / Right resize   Shift moves five' :
                    paired ? 'Tab moves   F2 expands activity   P hides rail' :
                    open ? 'F2 Activity   Rail at 116 cols' : 'F2 Activity   P pin   Esc back'}
                </Text>
              </Column>}
              {({w:width}) => <Column w={width} h={h}>
                <Status fg={0} bg={14}> ACTIVITY</Status>
                {activityList('rail')}
                <Text h={1}>E expand   P hide</Text>
              </Column>}
            </RailPane>}
        </Container>
        {/* Leave the last cell unused on terminals that scroll after a bottom-right write. */}
        <ActionStrip w={ctx.encoding === 'cp437' ? cols-1 : cols} id="post" commands={commands} onMore={menu} keep={['post.expand','post.back']} />
      </Column>
      {overlay && <Panel id={'overlay-'+overlay} modal center w={panelWidth} h={panelHeight}
        title={overlay === 'menu' ? 'Actions' : 'Activity'} kind="double" onKey={modalKey}>
        <Column>
          {overlay === 'menu' ?
            <CommandMenu id="choices" accessibleLabel="Actions" grow={1} commands={commands} /> :
            activityList('events')}
          <Button id="return" onActivate={close}>Esc Back</Button>
        </Column>
      </Panel>}
    </>;
  }, {
    pointer:true, initialFocus:'mail', theme:themes.ocean,
    async onKey(event, ctx) {
      const {key} = event;
      if (key.name === 'escape') {
        event.preventDefault();
        if (dragging) return;
        if (overlay) close();
        else back();
      } else if (ctx.cols >= 32 && ctx.rows >= 10 && !key.alt && !key.ctrl) {
        if (key.name === 'f2') expand();
        else if (key.name === 'f10') menu();
        else if (!await actions[Number(open)].dispatch(key)) return;
        event.preventDefault();
      }
    },
  });
}
