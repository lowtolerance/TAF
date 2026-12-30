// Free identifiers that TAF's session layer expects from Node. The bundler
// binds them by name, so nothing is added to the page's global object.
export {Buffer} from './buffer.js';
export const process = {env:{},platform:'browser',argv:[],versions:{}};
const jobs = new Map();
let last = 0;
function deliver(id) {
  const run = jobs.get(id);
  jobs.delete(id);
  run?.();
}
// Restricted web views can omit MessageChannel or throw on construction.
let schedule = id => setTimeout(deliver,0,id);
try {
  const {port1,port2} = new MessageChannel();
  port1.onmessage = ({data}) => deliver(data);
  schedule = id => port2.postMessage(id);
} catch { /* Keep the timer fallback. */ }
/** Yield to input and painting without the clamp that nested timers get. */
export function setImmediate(run,...args) { jobs.set(++last,() => run(...args)); schedule(last); return last; }
export function clearImmediate(id) { jobs.delete(id); }
