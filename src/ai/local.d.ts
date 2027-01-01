import type {Provider} from './index.js';
export function ollama(options:{model:string;port?:number}):Provider;
export function llamaCpp(options:{model:string;port?:number}):Provider;
