import {Chart,Sparkline,Meter,Waveform,Column,Row,Text,runView} from '@lowtolerance/taf';

const values=[21,39,30,52,66,42,80,49];
const samples=Float32Array.from({length:1024},(_,i)=>Math.sin(i/29)*Math.sin(i/300));
const modes=['line','column','bar'];
export default function charts(ui) {
  let mode=0;
  return runView(ui,({cols,rows})=>{
    if (cols<24 || rows<11) return <Text>Resize or Q to exit</Text>;
    return <Column w={cols} h={rows}>
      <Chart title={'Sample load (%) / '+modes[mode]} data={values} type={modes[mode]} w={cols} grow={2} minH={6} />
      <Row h={1}><Text w={10}>Trend</Text><Sparkline values={values} grow={1} /></Row>
      <Row h={1}><Text w={10}>Load 49%</Text><Meter value={49} max={100} warning={75} grow={1} /></Row>
      <Waveform samples={samples} fg={14} w={cols} minH={2} grow={1} />
      <Text h={1} fg={7}>Space chart   Q exit</Text>
    </Column>;
  },{onKey({key},ctx){
    if (key.ch===' ') mode=(mode+1)%modes.length;
    if (key.name==='escape' || key.ch?.toLowerCase()==='q') ctx.exit();
  }});
}
