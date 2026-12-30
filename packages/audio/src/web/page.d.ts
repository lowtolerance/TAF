import type { EngineAudio, HostOptions } from '../index.js';
/** For an app that runs in the page itself. Call `start` from every tap, click and key press. */
export function createPageAudio(options?:HostOptions & {
  /** Opt in to a playback session that can sound in phone Silent mode. Off by default. */
  playbackSession?:boolean;
  /** Address of the bundled mixer script. Defaults to worklet.js beside this module. */
  worklet?:string|URL }):{readonly service:EngineAudio; readonly running:boolean; start():Promise<boolean>; close():void};
