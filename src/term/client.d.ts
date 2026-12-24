import type { ByteTransport } from '../session/index.js';
import type { Capabilities, Profile } from './caps.js';
import type { Clock } from './decoder.js';

/** Settings a caller may choose. Plain JSON, so a host can save it per device. */
export type ClientChoices = Partial<Pick<Profile, 'encoding' | 'color' | 'blocks' | 'sixel' | 'mouse'>>;
export interface ClientCapabilities extends Capabilities {
  blocks: 'half' | 'quadrant' | 'sextant';
  sixel: boolean;
  /** What the terminal called itself. Absent if it did not say. */
  client?: {name: string; version?: string};
}
export interface DetectOptions {
  /** These win over anything detected. */
  choices?: ClientChoices;
  /** Limit for each of at most two rounds. Default 1000. */
  timeoutMs?: number;
  clock?: Clock;
}
/** Apply choices to a profile without asking the terminal. */
export function clientCaps(caps: Capabilities, choices?: ClientChoices): ClientCapabilities;
/** Ask the terminal, then update transport.caps. Call before creating its TerminalSession. */
export function detectClient(transport: ByteTransport, options?: DetectOptions): Promise<ClientCapabilities>;
