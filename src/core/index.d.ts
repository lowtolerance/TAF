// The host and application share one session implementation and one reader.
export { Screen, DEFAULT, BOLD, DIM, ITALIC, UNDERLINE, BLINK, REVERSE, rgb, hex } from '../term/screen.js';
export { makeCaps, capsForTerm } from '../term/caps.js';
export { TerminalSession, Disconnected } from '../session/index.js';
export { runApp } from '../runtime/index.js';
export { MemoryTransport } from '../transport/memory.js';
export { stdioTransport } from '../transport/stdio.js';
export type { AppView, Application } from '../runtime/index.js';
export type { Capabilities, Profile, ProfileName } from '../term/caps.js';
export type { ByteTransport } from '../session/index.js';
export type { Cell, CellStyle, TextStyle, ScreenSnapshot } from '../term/screen.js';
