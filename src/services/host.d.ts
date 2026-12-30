import type {Audio, AudioOptions} from './audio.js';
import type {AppPort, Hub, PortOptions} from './interop.js';
import type {Settings, createSettings} from './settings.js';
export interface Identity {
  readonly tenant:string;
  readonly user:string;
  readonly app:string;
  readonly generation:number;
  readonly signal:AbortSignal;
}
export interface Providers {
  preferences?: ReturnType<typeof createSettings>;
  data?: ReturnType<typeof createSettings>;
  interop?: {hub:Hub} & Pick<PortOptions,'grants'|'publish'|'subscribe'>;
  audio?: Omit<AudioOptions,'signal'>;
}
export interface Services {
  readonly preferences?: Settings;
  readonly data?: Settings;
  readonly interop?: AppPort;
  readonly audio?: Audio;
}
export function createInvocation(scope:Omit<Identity,'signal'> & {signal?:AbortSignal},providers?:Providers):{
  readonly identity:Identity;
  readonly services:Services;
  run<T>(work:(identity:Identity)=>T|Promise<T>):Promise<T>;
  dispose():void;
};
