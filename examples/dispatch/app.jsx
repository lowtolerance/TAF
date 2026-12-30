import {Button, CommandBar, Dialog, Layer, RichText, ScrollView, Text, createScrollReader, runView} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu} from '@lowtolerance/taf/ui/command-menu';

const reports = ['Ferry cleared the inlet','Lanterns lit on the pier','Bridge raised for the pilot boat',
  'Tide gauge checked','North buoy back on station','Weather desk reports clear skies'];

// Static, caller-local data. The same commands drive buttons, shortcuts and the overflow menu.
export default function dispatch(ui) {
  let sheet, count=0, exit;
  const reader = createScrollReader([]);
  function append() {
    const n = count++;
    reader.append({id:'log-'+n,text:String(n+1).padStart(3,'0')+'  '+reports[n%reports.length],
      style:{fg:n%2 ? 7 : 11}});
  }
  for (let n=0;n<48;n++) append();
  const close = ()=>{ sheet=undefined; };
  const commands = createCommands([
    {id:'log.help',key:'h',label:'Help',run:()=>{ sheet='Help'; }},
    {id:'log.latest',key:'l',label:'Latest',run:()=>{ close(); reader.follow(true); }},
    {id:'log.add',key:'a',label:'Add report',enabled:()=>count<999,run:()=>{ close(); append(); }},
    {id:'log.quit',key:'q',label:'Quit',run:()=>exit()},
  ]);
  return runView(ui,ctx=>{
    const {cols,rows,encoding,focused}=ctx;
    exit=ctx.exit;
    if (cols<22 || rows<8) return <Text>Resize or Q to quit</Text>;
    const width=Math.min(cols,46), height=Math.min(rows,8);
    return <Layer w={cols} h={rows}>
      <RichText w={cols} h={1} encoding={encoding} format="markdown">**Harbor Dispatch**  /  Watch log</RichText>
      <ScrollView id="log" reader={reader} y={2} w={cols} h={rows-4} scrollbar
        accessibleLabel="Watch log" encoding={encoding} focused={focused} wrap="word" />
      <CommandBar id="actions" y={rows-1} w={cols} commands={commands} keep={['log.help']}
        onMore={()=>{ sheet='Commands'; }} />
      <Dialog id="sheet" title={sheet || 'Commands'} open={!!sheet} w={width} h={height} bg={0} onDismiss={close}>
        {sheet==='Help' ? [
          <RichText key="guide" w={width-2} h={height-3} encoding={encoding} format="markdown">
            {'**Watch log**\nPgUp/PgDn scroll. End follows reports. Home returns to the start.'}
          </RichText>,
          <Button key="close" id="close" y={height-3} onActivate={close}>Close</Button>
        ] : <CommandMenu accessibleLabel="Available commands" id="choices" commands={commands} w={width-2} h={height-2} />}
      </Dialog>
    </Layer>;
  },{pointer:true,async onKey({key},ctx){
    if (key.name==='escape') ctx.exit();
    else await commands.dispatch(key);
  }});
}
