import type {Audio, Channel, Cue} from '../services/audio.js';
import type {FocusScopeProps} from './focus.js';
import type {TextProps, Tree, ViewNode} from './node.js';

export type AudioState = 'playing' | 'paused' | 'stopped';
export interface TrackerLocation {
  readonly order:number;
  readonly pattern:number;
  readonly row:number;
  readonly hits?:readonly number[];
}
export interface PlaybackCue extends Cue {
  readonly elapsed?:number;
  readonly position?:TrackerLocation | null;
}
export interface CueOptions {
  /** Defaults to playing. Mounting paused waits for the first play request. */
  state?:AudioState;
  channel?:Channel;
  /** Milliseconds after commit (0–1000). Changing the delay replaces this cue. */
  delayMs?:number;
  /** Change this to replay the same asset. */
  revision?:string | number;
}
export interface AudioCueProps extends CueOptions { asset:string }
/** Supply a host-owned audio service. Only the host may grant playback. */
export function AudioProvider(props:{value?:Audio; children?:Tree}):Tree;
/** A missing provider supplies a silent service. */
export function useAudio():Audio;
/** The cue becomes available after commit. Unmount or replacement stops only this cue. */
export function useCue(asset:string, options?:CueOptions):PlaybackCue | undefined;
export function AudioCue(props:AudioCueProps):null;
export interface AudioControlsProps extends Omit<FocusScopeProps,'as'|'arrows'|'children'> {
  state:AudioState;
  onChange(state:AudioState):void | Promise<void>;
  labels?:Partial<Record<'play'|'pause'|'resume'|'stop',string>>;
  autoFocus?:boolean;
}
export function AudioControls(props:AudioControlsProps):ViewNode;
export interface TrackerPositionProps extends Omit<TextProps,'children'> {
  position?:TrackerLocation | null;
  fallback?:string;
  format?(position:TrackerLocation):string;
}
export function TrackerPosition(props:TrackerPositionProps):ViewNode;
