import type { KitLocale } from './messages.js';
import type { Frame, Style, ViewNode } from '@lowtolerance/taf';
import type { Anchor, DocumentBlock } from '@lowtolerance/taf/ui/document';

export type ReaderBlock = (DocumentBlock & {style?: Style}) | {id: string; frame: Frame; alt: string};
export interface Reader {
  readonly anchor: Anchor | undefined;
  readonly following: boolean;
  append(block: ReaderBlock): void;
  restore(anchor: Anchor): void;
  /** Repeating the same query advances to the next match, wrapping once. */
  find(query: string): Anchor | undefined;
  follow(enabled: boolean): void;
}
export function createReader(source: string | Iterable<ReaderBlock>,
  options?: {anchor?: Anchor; follow?: boolean}): Reader;

export interface DocumentViewProps {
  id: string;
  reader: Reader;
  w: number;
  h: number;
  x?: number;
  y?: number;
  disabled?: boolean;
  focused?: string;
  accessibleLabel?: string;
  locale?: KitLocale;
  encoding?: 'utf8' | 'cp437';
  wrap?: 'grapheme' | 'word';
}
export function DocumentView(props: DocumentViewProps): ViewNode;
