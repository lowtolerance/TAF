/** Metres for positions, metres per second for velocities. Z defaults to zero. */
export type AudioPoint = {x:number; y:number; z?:number};
export type AudioBus = 'effects'|'ambience'|'voice'|'music';
export type AudioDirection = 'HERE'|'N'|'NE'|'E'|'SE'|'S'|'SW'|'W'|'NW'|'UP'|'DOWN';

export interface SpatialListener {
  position:AudioPoint;
  velocity?:AudioPoint;
  /** Defaults to north on an XY map, {x:0,y:-1}. */
  forward?:AudioPoint;
  /** Defaults to +Z. The right axis is up crossed with forward. */
  up?:AudioPoint;
}
export interface SpatialSource {
  /** Omit for non-positional audio. Required for the voice bus. */
  position?:AudioPoint;
  velocity?:AudioPoint;
  /** 1–48 printable ASCII characters for both ANSI and reader captions. */
  label?:string;
  bus?:AudioBus;
  /** 32 metres by default, 12 for proximity voice. */
  range?:number;
  gain?:number;
  /** Integer 0–255. Greater values take precedence. */
  priority?:number;
  loop?:boolean;
  /** Optional for looping ambience. Active only in the named listener zone. */
  zone?:string;
}
export interface Acoustics {
  /** Metres per second, default 343. */
  speedOfSound?:number;
  /** Return a value between zero for clear and one for fully blocked. */
  occlusion?:(listener:Readonly<Required<AudioPoint>>,source:Readonly<Required<AudioPoint>>)=>number;
}
export interface SpatialCue {
  readonly label:string;
  readonly bus:AudioBus;
  readonly direction:AudioDirection;
  readonly distance:number;
  /** -1 left, 0 centre, 1 right. */
  readonly pan:number;
  readonly gain:number;
  readonly left:number;
  readonly right:number;
  /** Doppler multiplier in [0.5, 2]. */
  readonly rate:number;
  readonly occlusion:number;
  readonly delayMs:number;
  /** Before bus levels, voice admission and host permissions. */
  readonly audible:boolean;
  /** Empty if outside hearing range, silent or wholly obstructed. */
  readonly caption:string;
}
export function spatialCue(listener:SpatialListener,source:SpatialSource,options?:Acoustics):SpatialCue;

export interface AudioZone {
  id:string;
  /** Lower bounds inclusive, upper bounds exclusive. Omit Z on both for all heights. */
  min:AudioPoint;
  max:AudioPoint;
  priority?:number;
  reverb?:number;
}
export interface SpatialMixerOptions extends Acoustics {
  listener?:SpatialListener;
  /** 8000–96000 Hz, default 48000. */
  sampleRate?:number;
  /** 1–32 voices, default 16. */
  maxVoices?:number;
  reverb?:number;
  zones?:readonly AudioZone[];
}
export interface SpatialMixer {
  readonly sampleRate:number;
  /** Includes voices waiting for a propagation delay or an ambient zone. */
  readonly active:number;
  readonly zone:string|null;
  listen(listener:SpatialListener):void;
  /** Copy normalized mono samples at the mixer rate. No samples means caption only.
   * A null id indicates that the request allocated no voice. */
  play(source:SpatialSource,samples?:Float32Array):{id:number|null;cue:SpatialCue};
  move(id:number,position:AudioPoint,velocity?:AudioPoint):boolean;
  setBus(bus:AudioBus|'master',level:number):void;
  /** Current audible emissions, independent of mute and device availability. */
  cues():SpatialCue[];
  /** Advance 1–65536 frames, returning interleaved stereo in [-1, 1]. */
  render(frames:number):Float32Array;
  /** Advance instead with signed 16-bit output for a TAF audio stream. */
  renderPCM(frames:number):Int16Array;
  stop(id:number):boolean;
  /** Discard voices and reflections. Keep listener, bus and zone settings. */
  clear():void;
}
export function createSpatialMixer(options?:SpatialMixerOptions):SpatialMixer;

export interface MusicDirector {
  /** Advance one simulation tick. The host applies these gains to its own tracks. */
  step(intensity:number):{track:string;levels:{id:string;gain:number}[]};
}
export function createMusicDirector(options:{
  /** Ascending thresholds in [0, 1], starting at zero. */
  layers:readonly {id:string;threshold:number}[];
  fadeTicks?:number;
  hysteresis?:number;
}):MusicDirector;
