/** A port number is local to one session. Channels are numbered 1 through 16. */
export interface MidiNote {
  readonly port:number;
  readonly channel:number;
  readonly note:number;
  readonly velocity:number;
  /** The key was released while its channel's sustain pedal was down. */
  readonly sustained:boolean;
}
export type MidiEvent =
  | Readonly<{type:'connect'|'disconnect'; port:number}>
  | Readonly<{type:'noteon'|'noteoff'; port:number; channel:number; note:number; velocity:number}>
  | Readonly<{type:'control'; port:number; channel:number; control:number; value:number}>
  | Readonly<{type:'pitchbend'; port:number; channel:number; value:number}>;
/** Read-only application service. The host retains device access. */
export interface MidiInput {
  readonly connected:boolean;
  readonly notes:readonly MidiNote[];
  /** Future events only. Returns an idempotent unsubscribe function. */
  subscribe(listener:(event:MidiEvent)=>void):()=>void;
}
export interface MidiInputPort {
  readonly id:number;
  /** Feed one complete short input message from a trusted host adapter. */
  receive(bytes:Uint8Array | readonly number[]):void;
  disconnect():void;
}
export interface MidiHost {
  readonly service:MidiInput;
  connect():MidiInputPort;
  /** Clear sustain and end all notes while retaining devices. */
  release():void;
  close():void;
}
export interface MidiOptions {
  signal?:typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
}
export function createMidiInput(options?:MidiOptions):MidiHost;
