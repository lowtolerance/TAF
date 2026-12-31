import type {AppView} from '../runtime/index.js';
import type {BoardOptions} from './board.js';

export function runBoard(ui:AppView,options:BoardOptions & {
  query?:string;
  /** Permit model review of caller questions. Off even when fixed explanations are enabled. */
  allowQuestionText?:boolean;
}):Promise<string|null>;
