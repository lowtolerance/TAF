import type {TerminalSession} from '../session/index.js';
import type {Audio,AudioOptions} from '../services/audio.js';
import type {AudioState} from './client.js';
import type {GraphicsMode,GraphicsRequest} from './bitmap.js';

export interface MediaOptions {
  granted?:boolean;
  consent?:boolean;
  /** Persistent terminal storage needs a separate affirmative decision. */
  cacheConsent?:boolean;
  sounds?:Readonly<Record<string,unknown>>;
  timeout?:number;
  /** Explicit host adapter takes precedence over native terminal audio. */
  host?:Omit<AudioOptions,'granted'|'consent'|'signal'>;
  graphics?:GraphicsRequest;
}
export interface MediaSnapshot {
  readonly route:'host'|'syncterm'|'silent';
  readonly audio:AudioState;
  readonly graphics:GraphicsMode;
  readonly cacheAllowed:boolean;
}
export interface SessionMedia {
  readonly audio:Audio;
  snapshot():MediaSnapshot;
  dispose():void;
}
export function negotiateMedia(session:TerminalSession,options?:MediaOptions):Promise<SessionMedia>;
