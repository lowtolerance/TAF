import {pathToFileURL} from 'node:url';
import {createInvocation} from '@lowtolerance/taf/host';
import {runBoard} from '@lowtolerance/taf/ai/board-ui';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession,Disconnected} from '@lowtolerance/taf/session';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {makeCaps} from '@lowtolerance/taf/term/caps';

const items=[
  {id:'tide-42',kind:'post',priority:97,title:'Morning ferry moves to Pier 6',
    summary:'The first ferry sails from Pier 6 at 07:15 through Friday. Bikes board last. Pick up a printed timetable at the lighthouse.'},
  {id:'jam',kind:'event',priority:90,title:'Eight colors at sea / ANSI jam',
    summary:'Meet in the Art room Friday at 20:00 board time. Bring one 80-column picture. The crew votes at midnight.'},
  {id:'tower',kind:'app',priority:82,title:'Beacon keeper',
    summary:'Take a five-minute shift in the lighthouse. Match the light patterns to guide boats to their moorings.'},
  {id:'charts',kind:'file',priority:75,title:'TIDE.ZIP / Pocket tide charts',
    summary:'Seven days of tides for North Bay in plain text. Includes a printable pocket chart.'},
  {id:'keys',kind:'help',priority:70,title:'Finding your way around',
    summary:'Press / to search the board. Enter shows the highlighted entry. Press Enter again to return its ID or Esc to go back.'},
  {id:'gallery',kind:'post',priority:87,title:'Gallery picks / Signals in the fog',
    summary:'A new collection of 16-color ships, lighthouses and radio towers is hanging in the Art room.'},
  {id:'quiz',kind:'app',priority:53,title:'The saltwater quiz',
    summary:'Test your knowledge of ship names, star charts and port flags. A new round opens each morning.'},
  {id:'guide',kind:'file',priority:48,title:'LIGHTS.TXT / Field guide',
    summary:'Learn to identify local beacons by their flash sequence. Includes a sketch of the lighthouse at Cape Ash.'},
  {id:'swap',kind:'event',priority:34,title:'Sunday radio swap',
    summary:'Trade parts at the old ferry terminal from 09:00 to noon. The radio club offers soldering lessons.'}
];
const published=new Set(items.map(item=>item.id));

export async function runDemo(ui,{provider}={}) {
  const host=createInvocation({tenant:'northbay',app:'daybreak',user:'visitor',generation:1});
  try {
    const id=await runBoard(ui,{identity:host.identity,items,authorize:id=>published.has(id),
      provider,enabled:!!provider,allowQuestionText:!!provider});
    return published.has(id) ? id : null;
  } finally { host.dispose(); }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [flag,model,...extra]=process.argv.slice(2);
  let provider;
  if (flag!==undefined) {
    if (!['--ollama','--llama'].includes(flag) || !model || model.startsWith('--') || extra.length)
      throw Error('Use --ollama MODEL or --llama MODEL to enable optional local explanations.');
    const {ollamaVision,llamaCppVision}=await import('@lowtolerance/taf/ai/vision-local');
    provider=(flag==='--ollama'?ollamaVision:llamaCppVision)({model});
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Use an interactive terminal.');
  const terminal=stdioTransport({caps:makeCaps('modern',{color:16})});
  let id;
  try {
    const session=new TerminalSession(terminal);
    try { id=await runApp(session,ui=>runDemo(ui,{provider})); }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { session.close(); }
  } finally { terminal.close(); }
  if (id) console.log('Selected '+id);
}
