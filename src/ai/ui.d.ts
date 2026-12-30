import type {AI,Message} from './index.js';
import type {ViewNode} from '@lowtolerance/taf/ui';
export function Assistant(props:{ai?:AI}):ViewNode;
export function Conversation(props:{messages:Message[];speaker?:string}):ViewNode;
export function Prompt(props:{onSend:(content:string)=>void;busy:boolean;onCancel:()=>void}):ViewNode;
