import type {Message} from './locale.js';

export const maxLocalePackBytes: number;
export type LocalePack = Readonly<Record<string,Readonly<Message>>>;
export interface LocalePackOptions {
  /** Limit plural forms to this locale's cardinal categories. */
  locale?: string;
  /** A validated source pack whose keys, placeholders and plural shapes must match. */
  base?: LocalePack;
}
export function parseLocalePack(source: string | Uint8Array, options?: LocalePackOptions): LocalePack;
export function pseudoLocalePack(source: string | Uint8Array): LocalePack;
