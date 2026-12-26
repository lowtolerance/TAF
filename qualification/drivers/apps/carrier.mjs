// A page served from this machine. No request leaves it.
import {createServer} from 'node:http';
import {once} from 'node:events';

const LINES = 400;
const page = `<!doctype html><title>Fixture</title><h1>Fixture page</h1>${Array.from({length:LINES},(_,i) => `<p>Line ${i+1} of the fixture, <a href="#${i}">with a link</a>.</p>`).join('')}`;
export default {
  measures:'One line of scrolling in a 400-paragraph page, until the page has moved',
  async setup() {
    const server = createServer((_,r) => { r.setHeader('content-type','text/html'); r.end(page); }).listen(0,'127.0.0.1');
    await once(server,'listening');
    return {url:`http://127.0.0.1:${server.address().port}/`,close:() => new Promise(r => { server.closeAllConnections(); server.close(r); })};
  },
  async open({load,shared,profile}) {
    const {default:app} = await load('src/app.js');
    return {
      app,services:{web:{start:shared.url,home:shared.url,allowPrivate:true,...(profile.caps === 'ansi' && {encoding:'cp437'})}},
      ready:text => text().includes('Line 1 of the fixture'),
      *steps() {
        // Paragraphs have a gap between them, so compare the whole page rather than guess the line.
        const body = text => text().split('\n').slice(1,-1).join('\n');
        for (let n = 0;; n++) {
          let before;
          // The first look happens before the key is sent, so it records where the page was.
          yield {send:n%40 < 20 ? '\x1b[B' : '\x1b[A',see:text => { const now = body(text); before ??= now; return now !== before; }};
        }
      },
      leave:['\x03'],
    };
  },
};
