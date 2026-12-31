// A trusted, loopback-only multiplayer demo. For real accounts the embedding
// host supplies its authenticated user ID directly to craft().
import { createServer } from 'node:net';
import { once } from 'node:events';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { telnetTransport } from '@lowtolerance/taf/transport/telnet';
import { runApp } from '@lowtolerance/taf/runtime';
import craft from './app.js';

async function caller(wire,room) {
  const session=new TerminalSession(wire);
  try {
    let name='';
    while(true) {
      const screen=session.screen;
      screen.clear();
      screen.put(1,1,'TAF-CRAFT / SUNSPIRE',{fg:11});
      screen.put(1,3,'Local player name (1-12)');
      screen.put(1,4,'> '+name+'_',{fg:14});
      session.flush();
      const key=await session.key(60000);
      if(!key || key.name==='escape') return;
      if(key.name==='enter' && name) break;
      if(key.name==='backspace') name=name.slice(0,-1);
      else if(name.length<12 && /^[a-zA-Z0-9_-]$/.test(key.ch??'')) name+=key.ch;
    }
    await runApp(session,ui=>craft(ui,{room,id:name.toLowerCase(),name}));
  } catch(error) {
    if(!(error instanceof Disconnected)) console.error('Craft session ended:',error.message);
  } finally {
    session.close();
    wire.close();
  }
}

export async function host(room,port) {
  const server=createServer(socket=>{
    telnetTransport(socket,{allowPlaintext:true},wire=>caller(wire,room));
  });
  server.maxConnections=8;
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  return server;
}
