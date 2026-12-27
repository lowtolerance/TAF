import type {EffectSpec,EffectCell,EffectPacket} from './effects.js';
import type {TerminalSession} from '../session/index.js';
import type {Audio,AudioOptions} from '../services/audio.js';
import type {AudioState} from './client.js';
import type {GraphicsMode,GraphicsRequest} from './bitmap.js';

export interface MediaOptions {
  granted?:boolean;
  consent?:boolean;
  effects?:boolean;
  reducedMotion?:boolean;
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
  effect(spec:EffectSpec):{
    readonly route:'static'|'server'|'client';
    readonly bytes:number;
    readonly packet:Readonly<EffectPacket>;
    sample(elapsed:number):EffectCell[];
  };
  snapshot():MediaSnapshot;
  dispose():void;
}
export function negotiateMedia(session:TerminalSession,options?:MediaOptions):Promise<SessionMedia>;
