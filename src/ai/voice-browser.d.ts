import type {VoiceBindings} from './voice.js';

export interface BrowserVoiceOptions {
  /** Requested speech language. Defaults to en-US. */
  lang?:string;
  /** Only set after explicit consent to browser-managed, possibly remote recognition. */
  allowRemoteRecognition?:boolean;
}
/** Call the available hooks from user gestures on a dedicated page. */
export function browserVoice(options?:BrowserVoiceOptions):Readonly<VoiceBindings>;
