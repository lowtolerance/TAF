import type { Audio, Channel, Cue } from '@lowtolerance/taf/audio';
export type { Channel };
export type Wave = 'sine'|'triangle'|'square'|'saw'|'noise'|'fm';
export interface Patch {
  wave?:Wave; freq?:number; to?:number; slide?:number; duty?:number;
  attack?:number; hold?:number; decay?:number; sustain?:number;
  vibrato?:number; vibratoRate?:number; arp?:readonly number[]; arpRate?:number;
  /** Used by the fm wave. */
  ratio?:number; index?:number;
  lowpass?:number; lowpassTo?:number; highpass?:number; drive?:number; crush?:number; downsample?:number;
  delay?:number; level?:number; tempo?:number;
  /** A tune in the PLAY language of BASIC and ANSI music. */
  play?:string;
  layers?:readonly Patch[];
}
interface Shared {
  channel?:Channel; loop?:boolean; gain?:number; pan?:number; fadeIn?:number; fadeOut?:number;
  /** Turn music and ambience down to this level while the sound plays. */
  duck?:number;
  room?:number; echo?:number;
  /** At the voice limit, a sound may replace effects of equal or lower priority. */
  priority?:number;
}
export type Sound = Shared & (
  {synth:Patch; sample?:never; module?:never; fm?:never} |
  {sample:Uint8Array; raw?:{rate:number; bits:8|16}; synth?:never; module?:never; fm?:never} |
  /** MOD, S3M, XM or native TAF-Tracker project JSON as UTF-8 bytes. */
  {module:Uint8Array; separation?:number; synth?:never; sample?:never; fm?:never} |
  /** A MUS, MIDI or SCI0 song for an AdLib card, with a GENMIDI lump or an SCI0 patch.003. */
  {fm:{song:Uint8Array; instruments:Uint8Array}; voices?:9|18; synth?:never; sample?:never; module?:never});
/** `hits` holds the instrument struck on each channel in this row, zero for none, or -1 when the row names none. */
export interface Position { order:number; pattern:number; row:number; hits:number[] }
export interface TrackInfo {
  readonly format:'MOD'|'S3M'|'XM'|'TAF-Tracker';
  readonly title:string;
  readonly channels:number;
  readonly orders:number;
  readonly patterns:number;
  /** Declared instrument slots. A standard MOD has 31, including empty slots. */
  readonly instruments:number;
  readonly seconds:number;
}
export interface Bank<Id extends string = string> {
  readonly ids:readonly Id[];
  readonly assets:ReadonlyMap<string,Readonly<{id:string; seconds:number}>>;
  get(id:string):Readonly<{id:string; seconds:number}>|undefined;
  has(id:string):boolean;
  describe():object[];
  /** A frozen tracker summary. Returns null for missing and non-tracker IDs. */
  trackInfo(id:string):TrackInfo|null;
  /** Native projects report lane numbers 1 through 8 for active hits. */
  position(id:string,seconds:number):Position|null;
}
export interface PlayOptions {
  channel?:Channel; gain?:number; pan?:number; speed?:number;
  /** Relative start delay in milliseconds, from 0 through 1000. */
  delayMs?:number;
}
export interface EngineCue extends Cue {
  readonly elapsed:number;
  /** Where a module is, for visuals that follow the music. Otherwise null. */
  readonly position:Position|null;
  /** Move the sound while it plays. */
  adjust(change:{gain?:number; pan?:number}):void;
}
/** Sound an app makes itself. `samples` holds left and right by turns. */
export interface Stream { readonly active:boolean; push(samples:Int16Array,rate:number):void; stop():void }
/** Everything TAF's Audio offers, so an app can use either. */
export interface EngineAudio extends Audio {
  level(channel:Channel):number;
  /** Transient voices never steal another voice or restart on a later grant. */
  play(id:string,options?:PlayOptions & {transient?:boolean;maxLateMs?:number}):EngineCue;
  /** Plays on this machine or in a page. Silent for a remote caller, since no audio crosses the wire. */
  stream(options?:{channel?:Channel; gain?:number}):Stream;
}
export const limits:Readonly<{assets:number; metadata:number; bytes:number; frames:number; events:number}>;
export function defineBank<Id extends string>(sounds:Record<Id,Sound>,options?:{onskip?(id:Id,error:Error):void}):Bank<Id>;
export function isBank(value:unknown):value is Bank;

export interface HostOptions { bank?:Bank; limit?:number; allow?:readonly Channel[] }
export interface Sink {
  readonly latencyMs?:number;
  readonly blocked?:boolean;
  /** Reserve the voice immediately. Start after delayMs or seek by at seconds. */
  start(voice:number,asset:string,options:PlayOptions & {channel:Channel; level:number; transient?:boolean; at?:number; maxLateMs?:number}):void;
  clear?():void; ended?(voice:number):void;
  stop(voice:number,immediate?:boolean):void; pause(voice:number):void; resume(voice:number):void; level(voice:number,level:number):void;
  adjust?(voice:number,change:{gain?:number; pan?:number}):void;
  open?(voice:number,options:{channel:Channel; level:number; gain:number}):void; push?(voice:number,samples:Int16Array,rate:number):void;
}
export function createSession(options:HostOptions & {sink:Sink; now?:() => number}):{
  readonly service:EngineAudio; grant(value:boolean):void; readonly granted:boolean; readonly disposed:boolean };
export function createRemoteAudio(options:HostOptions & {send(batch:{type:'audioBatch'; nonce:number; messages:object[]}):void; now?:() => number}):{
  readonly service:EngineAudio; configure(grant:{enabled:boolean; nonce:number}):void; drain():void; dispose():void };
/** Plays on this machine's speakers. Never give this service to a remote caller. */
export function createLocalAudio(options:HostOptions & {player?:{name:string; file:string; args?:string[]}; onerror?(error:Error):void}):{
  readonly service:EngineAudio; close():Promise<void> };

export type Event = PlayOptions & {at:number; play:string};
export interface RenderOptions {
  /** Integer Hz from 8000 to 192000. Defaults to 48000. */
  rate?:number;
  /** Explicit output length. Set this to render an excerpt within limits.frames. */
  seconds?:number;
  /** Seconds after the final event when seconds is omitted. Defaults to one. */
  tail?:number;
}
export function render(bank:Bank,what:string|readonly Event[],options?:RenderOptions):{left:Float32Array; right:Float32Array; rate:number};
export function renderWav(bank:Bank,what:string|readonly Event[],options?:RenderOptions):Uint8Array;
export function encodeWav(left:Float32Array,right:Float32Array,rate:number):Uint8Array;
export function parsePlay(text:string,tempo?:number):{notes:{at:number; note:number; seconds:number}[]; seconds:number};
export const channels:readonly Channel[];
export const waves:readonly Wave[];
