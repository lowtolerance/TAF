import type { EngineAudio, HostOptions } from '../index.js';
/** For an app that runs in the page itself. Call `start` from a click or key press. */
export function createPageAudio(options?:HostOptions):{readonly service:EngineAudio; readonly running:boolean; start():Promise<boolean>; close():void};
