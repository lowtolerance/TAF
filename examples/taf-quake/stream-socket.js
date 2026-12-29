import {WebSocket,WebSocketServer} from 'ws';
import {maxOutput} from './media-writes.js';

// Route every application write to one ordered response. Protocol control
// frames and incoming events stay on the authenticated WebSocket.
class StreamSocket extends WebSocket {
  get bufferedAmount(){
    return super.bufferedAmount+(this.output?.writableLength??0);
  }
  send(data,options,callback){
    const res=this.output;
    if(!res)return super.send(data,options,callback);
    if(typeof options==='function'){callback=options;options=undefined;}
    const text=options?.binary===false || typeof data==='string';
    const bytes=typeof data==='string'?Buffer.from(data):data;
    if(!bytes.length || bytes.length>maxOutput || this.bufferedAmount+bytes.length>maxOutput){
      this.terminate();
      callback?.(Error('Output limit'));
      return;
    }
    const frame=Buffer.allocUnsafe(4+bytes.length);
    frame.writeUInt32LE(bytes.length+(text?0x80000000:0));
    frame.set(bytes,4);
    res.write(frame,callback);
  }
}
export class StreamServer extends WebSocketServer {
  constructor(options){super({...options,WebSocket:StreamSocket});}
}

export function attachStream(req,res,origin,peers){
  const peer=peers.get(req.headers['x-taf-stream']);
  if(req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0 ||
     req.method!=='POST'||req.headers.host!==new URL(origin).host||req.headers.origin!==origin||
     !peer?.offered || peer.socket.readyState!==1 || peer.socket.output){
    res.writeHead(404).end();
    return;
  }
  peer.offered=false;
  res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
  // Verify a readable body before switching away from WebSocket output.
  if(req.headers['x-taf-probe']==='1')res.write(Buffer.of(1));
  else res.flushHeaders();
  peer.response=res;
  res.once('close',()=>{
    if(peer.socket.output===res)peer.socket.terminate();
    peer.response=undefined;
  });
  peer.socket.once('close',()=>res.end());
}
