import type {AppView} from '../runtime/index.js';
import type {BoardOptions} from './board.js';

export function runBoard(ui:AppView,options:BoardOptions & {query?:string}):Promise<string|null>;
