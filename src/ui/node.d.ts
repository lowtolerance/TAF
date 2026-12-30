import type { Channel } from '../services/audio.js';
import type { Breakpoints, SizeQuery, ContainerSize } from './responsive.js';
import type { TimelineSpec, TimelineCue } from './timeline.js';
import type { Theme } from './theme.js';
import type { Activate, Change, FocusEvent, Handler, KeyEvent, KeyInput, WidgetEvent } from './view.js';

export type Key = string | number | null;
export type Tree = ViewNode | string | number | boolean | null | undefined | readonly Tree[];
export type View = Tree;
export type Component<P> = (props: P) => Tree;

export interface Frame {
  readonly cols: number;
  readonly rows: number;
  readonly ch: readonly string[];
  readonly fg: ArrayLike<number>;
  readonly bg: ArrayLike<number>;
  readonly at: ArrayLike<number>;
  /** Optional byte coverage per cell. Omit for a fully covered frame. */
  readonly coverage?: ArrayLike<number>;
}

export interface Style {
  fg?: number;
  bg?: number;
  at?: number;
}

export interface Sizing {
  minW?:number;
  maxW?:number;
  minH?:number;
  maxH?:number;
  shrink?:number;
  priority?:number;
  hidden?:boolean;
}
export interface LayoutOverride extends Sizing, Style {
  zIndex?:number;
  x?:number;
  y?:number;
  w?:number;
  h?:number;
  grow?:number;
  center?:boolean;
}
// Only properties supported by this intrinsic can change at a breakpoint.
export type Responsive<T extends object = {}> = Readonly<Record<string,LayoutOverride & T>>;
interface Bounds extends Style, Sizing {
  /** Sibling paint order. Does not reorder keyboard navigation. */
  zIndex?: number;
  responsive?:Responsive;
  accessibleLabel?: string;
  /** A short hint or description in the caller's language. */
  accessibleDescription?: string;
  /** Inherited BCP 47 language of the semantic content. */
  language?: string;
  /** Omit this passive decoration from reading order. Children remain independent. */
  decorative?: boolean;
  grow?: number;
  theme?: Theme;
  center?: boolean;
  id?: string;
  disabled?: boolean;
  /** Prefer this eligible control on initial entry. Existing focus wins on redraw. */
  autoFocus?: boolean;
  focusStyle?: Style;
  onKeyCapture?: Handler<KeyEvent>;
  onKey?: Handler<KeyEvent>;
  onFocus?: (event: FocusEvent) => void;
  onBlur?: (event: FocusEvent) => void;
  key?: Key;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

interface CustomProps extends Bounds {
  focusable?: boolean;
}
export interface ScrollRequest {
  readonly target: string;
  readonly currentTarget: string;
  readonly deltaRows: -1 | 1;
}

interface ContainerProps extends CustomProps {
  /** Last modal in paint order owns focus. Requires an explicit stable id. */
  modal?: boolean;
  /** Return true when the step was consumed, false to try the enclosing container. */
  onScroll?(request: ScrollRequest): boolean | Promise<boolean>;
}
export interface LayoutProps extends ContainerProps {
  responsive?:Responsive<Pick<LayoutProps,'wrap'|'direction'|'gap'|'padding'|'align'|'justify'>>;
  wrap?:boolean;
  direction?:'row'|'column';
  gap?: number;
  padding?: number;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end';
  children?: Tree;
}
export type ContainerContent = (size:ContainerSize,encoding:'utf8'|'cp437')=>Tree;
export interface GeometryProps extends Omit<LayoutProps,'children'> {
  breakpoints?:Breakpoints;
  children?:Tree | ContainerContent;
}
export function ContainerQuery(props:SizeQuery & {children?:Tree; otherwise?:Tree}):Tree;
export type BlendMode = 'normal' | 'screen' | 'multiply' | 'add';
export interface CompositeProps {
  /** Uniform source coverage, from zero to one. */
  opacity?: number;
  blend?: BlendMode;
  /** Replace the first N indexed colors before blending. */
  palette?: readonly number[];
}
export interface LayerProps extends ContainerProps, CompositeProps {
  padding?: number;
  children?: Tree;
}
export interface BoxProps extends ContainerProps {
  responsive?:Responsive<{padding?:number}>;
  padding?: number;
  kind?: 'single' | 'double' | 'round' | 'block' | 'heavy';
  title?: string;
  titleStyle?: Style;
  fillInside?: boolean;
  children?: Tree;
}
export type TextOverflow = 'clip' | 'ellipsis' | 'scroll';
export interface TextProps extends CustomProps {
  responsive?:Responsive<Pick<TextProps,'wrap'|'align'|'overflow'>>;
  wrap?:'word'|'grapheme'|false;
  encoding?:'utf8'|'cp437';
  overflow?: TextOverflow;
  align?: 'start' | 'center' | 'end';
  children?: Tree;
}
/** A completed primary click or vertical wheel step on a painted frame cell. */
export type SurfacePointerEvent = {
  readonly type: 'pointer';
  readonly target: string;
  /** Zero-based frame coordinates, including any cells clipped from the origin. */
  readonly col: number;
  readonly row: number;
  /** Zero-based coordinates on the destination screen. */
  readonly screenCol: number;
  readonly screenRow: number;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly ctrl: boolean;
} & (
  | {readonly action: 'click'; readonly button: 0; readonly deltaRows: 0}
  | {readonly action: 'wheel'; readonly button: null; readonly deltaRows: -1 | 1}
);

/** Primary-button drag, captured by the original surface until release.
 * Local coordinates may leave the frame. No movement means a normal click. */
export interface SurfaceDragEvent {
  readonly type: 'drag';
  readonly action: 'move' | 'end';
  readonly target: string;
  readonly button: 0;
  readonly startCol: number;
  readonly startRow: number;
  readonly previousCol: number;
  readonly previousRow: number;
  readonly col: number;
  readonly row: number;
  readonly screenCol: number;
  readonly screenRow: number;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly ctrl: boolean;
}

export interface SurfaceProps extends CustomProps, CompositeProps {
  /** One coverage byte per source cell, before clipping. */
  mask?: Uint8Array;
  /** Explicit pass-through for a passive overlay. Defaults to rectangular hits. */
  pointerEvents?: 'auto' | 'none';
  /** Composite spaces as holes. Other glyphs and hit bounds are unchanged. */
  transparentSpaces?: boolean;
  /** Requires a stable id. Commit reversible changes on end. */
  onDrag?: Handler<SurfaceDragEvent>;
  /** Handles a gesture directly. Return false to allow normal wheel scrolling. */
  onPointer?: (event: SurfacePointerEvent) => boolean | void | Promise<boolean | void>;
  /** Read on demand. Describe the content, independent of animation frames. */
  describe?(): string;
  frame: Frame;
  /** Independent prior scene for a wipe, slide or cut on this surface. */
  outgoingFrame?: Frame;
  /** Restart interrupted replacements from the last composite for this target. */
  continueTransition?: boolean;
  /** Optional sprite frames indexed by a timeline. Keep frame as the static fallback. */
  frames?: readonly Frame[];
  children?: never;
}

interface Labeled extends Bounds {
  label?: string;
  children?: Tree;
}
export type FieldValue = string | boolean | number;
export type FormValues = Readonly<Record<string, FieldValue>>;
export type FormErrors = Readonly<Record<string, string>>;
export interface FormEvent<K extends 'submit' | 'invalid' | 'reset'> {
  readonly type: K;
  readonly target: string;
  readonly key: KeyInput;
  readonly values: FormValues;
}
type Validation<T> = T | null | void;
interface Field<T> {
  name?: string;
  required?: boolean | string;
  validate?(value: T, values: FormValues): Validation<string> | Promise<Validation<string>>;
  errorStyle?: Style;
}
export interface FormProps extends LayoutProps {
  messages?: {required?:string; protectedError?:string};
  validate?(values: FormValues): Validation<FormErrors> | Promise<Validation<FormErrors>>;
  onSubmit?: Handler<FormEvent<'submit'>>;
  onInvalid?: Handler<FormEvent<'invalid'> & {readonly errors: FormErrors}>;
  onReset?: Handler<FormEvent<'reset'>>;
}
export interface FormErrorProps extends Bounds {
  responsive?:Responsive<{overflow?:TextOverflow}>;
  overflow?: TextOverflow;
  name?: string;
  children?: never;
}
export interface ButtonProps extends Labeled {
  submit?: boolean;
  reset?: boolean;
  onActivate?: Activate<undefined>;
}
export interface CheckboxProps extends Labeled, Field<boolean> {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: Change<boolean>;
}
export interface InputProps extends Bounds, Field<string> {
  /** Opt in to whole-grapheme editing with this terminal's encoding. */
  textProfile?: import('../term/measure.js').MeasureProfile;
  readOnly?: boolean;
  children?: never;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  password?: boolean;
  maxLength?: number;
  onChange?: Change<string>;
  onActivate?: Activate<string>;
}
export type Item = string | {label: string; disabled?: boolean; action?: Activate<number>};
export interface ListProps extends Bounds, Field<number> {
  responsive?:Responsive<{overflow?:TextOverflow}>;
  overflow?: TextOverflow;
  children?: never;
  items: readonly Item[];
  selected?: number;
  defaultSelected?: number;
  selectedStyle?: Style;
  onChange?: Change<number>;
  onActivate?: Activate<number>;
}
export type EditorProps = Omit<InputProps, 'password' | 'onActivate'> & {
  /** One-based line and UTF-16 column on mount or value replacement. Defaults to end of text. */
  initialCursor?: {line:number; column:number};
};
export type TableCell = string | number | boolean | null | undefined;
export type TableRow = readonly TableCell[] | Readonly<Record<string, TableCell>>;
export type TableColumn = string | {
  key?: string | number;
  label: string;
  w?: number;
  grow?: number;
  align?: 'start' | 'center' | 'end';
  sortable?: boolean;
  overflow?: TextOverflow;
};
export interface TableSort {
  column: number;
  direction: 'asc' | 'desc';
}
export interface TableProps extends Omit<ListProps, 'items'> {
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
  header?: boolean;
  headerStyle?: Style;
  emptyText?: string;
  sort?: TableSort | null;
  defaultSort?: TableSort | null;
  onSort?: Handler<WidgetEvent<TableSort | null, 'sort'>>;
}
export interface ProgressProps extends Bounds {
  children?: never;
  value: number;
}
export interface StatusProps extends Labeled {
  responsive?:Responsive<Pick<StatusProps,'align'|'overflow'>>;
  overflow?: TextOverflow;
  align?: 'start' | 'center' | 'end';
}

export namespace JSX {
  type Element = ViewNode;
  type ElementType = keyof IntrinsicElements | Component<never>;
  interface ElementChildrenAttribute { children: unknown }
  interface IntrinsicAttributes { key?: Key }
  interface IntrinsicElements {
    stack: LayoutProps;
    container: GeometryProps;
    box: BoxProps;
    layer: LayerProps;
    text: TextProps;
    surface: SurfaceProps;
    row: LayoutProps;
    column: LayoutProps;
    button: ButtonProps;
    checkbox: CheckboxProps;
    input: InputProps;
    menu: ListProps;
    list: ListProps;
    tabs: ListProps;
    form: FormProps;
    formError: FormErrorProps;
    editor: EditorProps;
    table: TableProps;
    progress: ProgressProps;
    status: StatusProps;
  }
}

export interface ViewNode {
  type: JSX.ElementType;
  props: Readonly<Record<string, unknown>>;
  key: Key | undefined;
}

export type NormalizedNode = {
  [K in keyof JSX.IntrinsicElements]: {
    type: K;
    props: Omit<JSX.IntrinsicElements[K], 'key' | 'children'> & {
      children: (NormalizedNode | string)[];
    };
    key: Key | undefined;
  }
}[keyof JSX.IntrinsicElements];

export interface TimelinePlaybackOptions {
  onCue?(cue: TimelineCue): void;
  onMarker?(name: string): void;
  /** Optional service supplied by the host. Each cue is a one-shot, never a clock. */
  audio?: import('../services/audio.js').Audio;
  /** Like tracks, mappings are compiled once per revision. */
  cues?: readonly {
    name:string;
    asset:string;
    channel?:Channel;
    /** Milliseconds after the marker or tick (0–1000). */
    delayMs?:number;
    /** Tolerated lateness after that offset. Default 120, range 0–1000. */
    maxLateMs?:number;
  }[];
}
export interface TimelineProps extends TimelinePlaybackOptions {
  spec: TimelineSpec;
  revision?: string | number;
  children?: Tree;
}
export function Timeline(props: TimelineProps): Tree;
export function Fragment(props: { children?: Tree }): Tree;
export function createElement(type:'container', props?:GeometryProps | null, ...children:Tree[] | [ContainerContent]):ViewNode;
export function createElement(type: 'row' | 'column' | 'stack', props?: LayoutProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'button', props?: ButtonProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'checkbox', props?: CheckboxProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'status', props?: StatusProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'input', props?: InputProps | null): ViewNode;
export function createElement(type: 'menu' | 'list' | 'tabs', props: ListProps): ViewNode;
export function createElement(type: 'form', props?: FormProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'formError', props?: FormErrorProps | null): ViewNode;
export function createElement(type: 'editor', props?: EditorProps | null): ViewNode;
export function createElement(type: 'table', props: TableProps): ViewNode;
export function createElement(type: 'progress', props: ProgressProps): ViewNode;
export function createElement(type: 'layer', props?: LayerProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'box', props?: BoxProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'text', props?: TextProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'surface', props: SurfaceProps): ViewNode;
export function createElement<P extends object>(
  type: Component<P>, props: P & JSX.IntrinsicAttributes, ...children: Tree[]
): ViewNode;
export function createElement(type: Component<{}>, props?: null, ...children: Tree[]): ViewNode;
export function normalize(tree: Tree): (NormalizedNode | string)[];
