import type { Buffer } from 'node:buffer';
import type { Screen } from './screen.js';
export interface SceneHooks {
  clock: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
  /** true when the picture is ready, false when the session should return to text. */
  changed(ready: boolean): void;
}
/** Host-only output for a client that draws by instruction. One per session. */
export interface SceneSurface {
  readonly mode: 'rbi' | 'text';
  readonly state: 'idle' | 'waiting' | 'ready' | 'settling' | 'off';
  readonly counters: Readonly<{ setups: number; frames: number; packets: number; bytes: number; resets: number }>;
  open(hooks: SceneHooks): void;
  offer(screen: Screen): Buffer | undefined;
  consume(sequence: string): boolean;
  frame(screen: Screen, drawings?: readonly unknown[]): Buffer | false | undefined;
  close(next?: 'idle' | 'off'): Buffer | undefined;
  resized(): Buffer | undefined;
}
export function rbiSurface(options?: { timeoutMs?: number; limit?: number }): SceneSurface;
