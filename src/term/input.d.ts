import type { KeyInput } from '../ui/view.js';

export type { KeyInput };
/** Parse a complete input string. Use createKeyDecoder for chunks. */
export function parseKeys(text: string): KeyInput[];
