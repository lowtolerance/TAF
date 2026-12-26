import type { Navigation } from './routes.js';
import type { Tree } from './node.js';
export function Link(props:{id:string,navigation:Navigation,to:string,children:string,onError:(error:unknown)=>void}):Tree
