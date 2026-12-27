import type {TerminalSession} from '../session/index.js';
import type {Audio} from '../services/audio.js';

/** Host only. Attach before entering the app and dispose before closing the terminal.
 * Cache writes persist on the caller's device. Disable cache to exclude trackers. */
export function createSyncTermAudio(session:TerminalSession, options?:{
  granted?:boolean;
  consent?:boolean;
  sounds?:Readonly<Record<string,unknown>>;
  timeout?:number;
  cache?:boolean;
}):Promise<Audio>;
