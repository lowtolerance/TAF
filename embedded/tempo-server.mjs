// Local sample for the desktop or a companion joined to the A2 access point.
import {createServer} from 'node:http';

const [bpm='137',mode]=process.argv.slice(2);
if (!/^[1-9][0-9]{0,3}$/.test(bpm)||(mode!==undefined&&mode!=='--a2'))
  throw Error('Usage: node embedded/tempo-server.mjs [1-9999] [--a2]');
const host=mode==='--a2'?'192.168.4.2':'127.0.0.1';
createServer((req,res)=>{
  const ok=req.method==='GET'&&req.url==='/tempo';
  const body=ok?bpm:'';
  res.writeHead(ok?200:404,{'Content-Length':body.length,'Content-Type':'text/plain',Connection:'close'});
  res.end(body);
}).listen(8787,host,()=>console.log('Serving '+bpm+' BPM at http://'+host+':8787/tempo'));
