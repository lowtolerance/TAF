import {TerminalSession} from '@lowtolerance/taf/session';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {detectClient} from '@lowtolerance/taf/term/client';
import {createQuake} from './index.js';

const [engine,dataDir,saveDir,map,port]=process.argv.slice(2);
if(!saveDir) throw Error('node local.js ENGINE DATA SAVES [MAP] [PORT]');
const game=await createQuake({engine,dataDir,saveDir,map,port:port?Number(port):undefined});
const transport=stdioTransport();
try {
  await detectClient(transport,{allow:{kittyGraphics:true,sixel:true,mouse:true,keyboard:true}});
  const session=new TerminalSession(transport);
  try {await game.run(session,{id:'local',name:'Local'});}
  finally {session.close();}
} finally {
  transport.close();
  await game.close();
}
