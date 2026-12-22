import type { KeyInput } from './input.js';

export interface Clock {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

export interface DecoderOptions {
  encoding?: 'utf8' | 'cp437';
  escapeMs?: number;
  clock?: Clock;
}

export interface KeyDecoder {
  write(chunk: string | Uint8Array): void;
  reset(): void;
}

export function createKeyDecoder(emit: (key: KeyInput) => void, options?: DecoderOptions): KeyDecoder;
