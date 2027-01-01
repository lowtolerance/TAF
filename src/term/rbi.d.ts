import type { Buffer } from 'node:buffer';
import type { Screen } from './screen.js';
export interface SceneHooks {
  clock: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
  /** true when the picture is ready, false when the session should return to text. */
  changed(ready?: boolean, end?: Uint8Array): void;
  /** Call this with the current screen when the writer has room, and send what it returns. */
  text(render: (screen: Screen, caps: import('./caps.js').Capabilities) => Uint8Array): void;
}
/** Host-only output for a client that draws by instruction. One per session. */
export interface SceneSurface {
  readonly mode: 'rbi' | 'text';
  readonly state: 'idle' | 'waiting' | 'ready' | 'settling' | 'resting' | 'off';
  /** True while hold() keeps the picture away. */
  readonly held: boolean;
  readonly counters: Readonly<{ setups: number; frames: number; packets: number; bytes: number; resets: number }>;
  open(hooks: SceneHooks): void;
  offer(screen: Screen): Buffer | undefined;
  consume(sequence: string): boolean;
  frame(screen: Screen, drawings?: readonly unknown[]): Buffer | false | undefined;
  close(next?: 'idle' | 'resting' | 'off'): Buffer | undefined;
  resized(): Buffer | undefined;
  /** Keep text or another picture on screen until the returned function is called. */
  hold(): () => void;
}
export function rbiSurface(options?: { timeoutMs?: number; view?: boolean; limit?: number }): SceneSurface;
