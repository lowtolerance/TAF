// Practice services on this computer, so the demo contacts nothing outside.
// The API fails for 20 seconds of every 75 and Search is sometimes slow.
import { createServer } from 'node:http';
import { createServer as tcp } from 'node:net';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openHub } from './hub.js';

export async function openDemo() {
  const began = Date.now();
  const web = createServer((request, response) => {
    const t = (Date.now()-began)/1000%75, slow = request.url === '/search' && Math.random() < .15;
    const down = request.url === '/api' && t > 25 && t < 45;
    setTimeout(() => { response.statusCode = down ? 503 : 200; response.end('Welcome to the practice store'); },slow ? 400 : 5+Math.random()*30);
  });
  const mail = tcp(socket => { socket.on('error',() => {}); socket.end(); });
  web.listen(0,'127.0.0.1'); mail.listen(0,'127.0.0.1');
  await Promise.all([once(web,'listening'),once(mail,'listening')]);
  const root = 'http://127.0.0.1:' + web.address().port, dir = mkdtempSync(join(tmpdir(),'lookout-demo-'));
  const stop = () => { web.close(); web.closeAllConnections(); mail.close(); rmSync(dir,{recursive:true,force:true,maxRetries:5}); };
  try {
    const hub = await openHub({dir, title:'Lookout demo', config:{failures:2, checks:[
      {name:'Storefront', web:root+'/shop', contains:'Welcome', every:3, group:'Website'},
      {name:'Search', web:root+'/search', slow:200, every:3, group:'Website'},
      {name:'Public API', web:root+'/api', every:3, group:'Services'},
      {name:'Mail', port:'127.0.0.1:' + mail.address().port, every:5, group:'Services'},
      {name:'This disk', disk:'.', free:5, every:15, group:'This computer'},
    ]}});
    return {hub, async close() { await hub.close(); stop(); }};
  } catch (error) { stop(); throw error; }
}
