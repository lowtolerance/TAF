import type {MidiInput, MidiOptions} from '../services/midi.js';

/** Structural options keep this export usable without DOM ambient types. */
export interface PageMidiOptions extends MidiOptions {
  navigator?:{
    readonly userActivation?:{readonly isActive:boolean};
    requestMIDIAccess?(options:{sysex:false}):Promise<unknown>;
  };
  document?:{readonly hidden:boolean; readonly defaultView:unknown};
}
export interface PageMidi {
  readonly service:MidiInput;
  readonly supported:boolean;
  /** Permission granted. There may still be no connected inputs. */
  readonly running:boolean;
  /** Call synchronously from a dedicated Enable MIDI click or keydown. */
  start(event:{readonly isTrusted:boolean; readonly type:string; readonly repeat?:boolean}):Promise<boolean>;
  /** Release all devices. Starting again requires another gesture. */
  stop():void;
  /** End this browser session permanently. Safe to repeat. */
  close():void;
}
export function createPageMidi(options?:PageMidiOptions):PageMidi;
