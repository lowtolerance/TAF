import type {TextProps, Tree, ViewNode} from './node.js';
import type {createLocale} from '../services/locale.js';

export type Locale = ReturnType<typeof createLocale>;
export function LocaleProvider(props:{value: Locale; children?: Tree}): Tree;
export function useLocale(): Locale;
export interface LocalizedTextProps extends Omit<TextProps,'children'> {
  message: string;
  values?: Readonly<Record<string,string|number>>;
  /** Optionally clip at a grapheme boundary while preserving the full accessible label. */
  maxCells?: number;
  /** Used when clipping or wrapping. Independent of the chosen language. */
  encoding?: 'utf8' | 'cp437';
}
export function LocalizedText(props: LocalizedTextProps): ViewNode;
