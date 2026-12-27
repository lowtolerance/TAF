// Free identifiers that TAF's session layer expects from Node. The bundler
// binds them by name, so nothing is added to the page's global object.
export {Buffer} from './buffer.js';
export const process = {env:{},platform:'browser',argv:[],versions:{}};
const {port1,port2} = new MessageChannel(), jobs = new Map();
let last = 0;
port1.onmessage = ({data}) => { const run = jobs.get(data); jobs.delete(data); run?.(); };
/** Yield to input and painting without the clamp that nested timers get. */
export function setImmediate(run,...args) { jobs.set(++last,() => run(...args)); port2.postMessage(last); return last; }
export function clearImmediate(id) { jobs.delete(id); }
