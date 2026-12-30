import type {Frame, Style, ViewNode, BoxProps, Tree} from './node.js';
import type {Anchor, DocumentBlock} from './document.js';
import type {createCommands} from './commands.js';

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
export function createScrollReader(source: string | Iterable<ReaderBlock>,
  options?: {anchor?: Anchor; follow?: boolean}): Reader;

export interface ScrollViewProps {
  id: string;
  reader: Reader;
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  disabled?: boolean;
  focused?: string;
  accessibleLabel?: string;
  followingLabel?:string;
  matchLabel?:string;
  /** Show a block-relative position indicator. */
  scrollbar?:boolean;
  /** Virtual line width for left/right panning, up to 300 cells. */
  contentWidth?:number;
  grow?:number;
  encoding?: 'utf8' | 'cp437';
  wrap?: 'grapheme' | 'word';
}
export function ScrollView(props: ScrollViewProps): ViewNode;

export interface CommandBarProps {
  /** Focus scope, also the prefix for /more and /<command id>. */
  id: string;
  commands: ReturnType<typeof createCommands>;
  /** Prefer these IDs when space runs short. Registry order always wins ties. */
  keep?: readonly string[];
  /** Open the full, currently authorized command list. */
  onMore(): void | Promise<void>;
  showKeys?: boolean;
  moreLabel?: string;
  disabled?: boolean;
  w?: number;
  x?: number;
  y?: number;
}
export function CommandBar(props: CommandBarProps): ViewNode;

export interface RichTextProps {
  /** Literal runs or bounded source text. Markdown supports bold and inline code. */
  children:string | readonly (string | (Style & {text:string}))[];
  format?:'plain'|'markdown'|'ansi';
  accessibleLabel?:string;
  encoding?:'utf8'|'cp437';
  wrap?:'word'|'grapheme';
  w?:number;
  h?:number;
  x?:number;
  y?:number;
  grow?:number;
}
export function RichText(props:RichTextProps):ViewNode;
export interface DialogProps extends Pick<BoxProps,'w'|'h'|'x'|'y'|'center'|'fg'|'bg'|'kind'|'children'|'padding'|'zIndex'> {
  id:string;
  title:string;
  open?:boolean;
  /** Escape requests dismissal. The caller owns open state. */
  onDismiss():void | Promise<void>;
}
export function Dialog(props:DialogProps):Tree;
