import {AppShell,DataGrid,TreeView,createTreeView,createDataGrid,Input,Text,Column,runView} from '@lowtolerance/taf';

const ports=['North Pier','South Dock','West Basin'];
const fleet=Array.from({length:120},(_,i)=>({
  number:i+1,ship:['Cormorant','Osprey','Heron','Egret'][i%4]+' '+(i+1),
  port:ports[i%3],berth:(i*17)%131+1,
}));

export default function harborOffice(ui) {
  const tree=createTreeView([{id:'all',label:'All vessels',
    children:()=>ports.map((label,i)=>({id:'p'+i,label}))}]);
  const grid=createDataGrid({rows:fleet,rowKey:'number',columns:[
    {key:'ship',label:'Vessel',w:16},{key:'port',label:'Port',w:14},
    {key:'berth',label:'Berth',w:7,align:'end'}]});
  let side=19, navigation=false, query='', detail='', port='All vessels';
  function select(item) {
    port=item.label;
    detail='';
    grid.replace(item.id==='all' ? fleet : fleet.filter(row=>row.port===port));
  }
  return runView(ui,ctx=>{
    const {cols,rows,focused}=ctx;
    if (rows<5 || cols<18) return <Text>Resize or Esc</Text>;
    const narrow=cols<48;
    return <AppShell id="office" w={cols} h={rows} sideWidth={side} onResize={n=>{side=n;}}
      minSide={14} minMain={33} showSidebar={navigation} focused={focused}
      header={<Text fg={11} overflow="ellipsis">{'Harbor Office / '+port}</Text>}
      footer={<Text fg={14} overflow="ellipsis">{detail || (narrow?'F2 panes  Esc quit':
        'Tab focus  Space sort  +/- width  Enter berth  Esc quit')}</Text>}
      sidebar={bounds=><TreeView {...bounds} id="ports" tree={tree} accessibleLabel="Ports"
        onSelect={select} onActivate={item=>{select(item);navigation=false;}} />}>
      {({w,h})=><Column w={w} h={h}>
        <Input id="filter" w={w} h={1} accessibleLabel="Filter vessels" placeholder="Filter vessels"
          value={query} maxLength={64} onChange={({value})=>{query=value;detail='';}}
          onActivate={()=>{ctx.focus('ships');}} />
        <DataGrid id="ships" grid={grid} query={query} w={w} h={h-1} resizable
          accessibleLabel="Vessels" emptyText="No matching vessels" onSelect={()=>{detail='';}}
          onActivate={({row})=>{detail=row.ship+' / Berth '+row.berth;}} />
      </Column>}
    </AppShell>;
  },{pointer:true,onKey({key},ctx){
    if (key.name==='escape') { if (detail) detail=''; else ctx.exit(); }
    if (key.name==='f2') { navigation=!navigation; detail=''; }
  }});
}
