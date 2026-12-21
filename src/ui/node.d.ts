import type { Activate, Change, FocusEvent, Handler, KeyEvent } from './view.js';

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
}

export interface Style {
  fg?: number;
  bg?: number;
  at?: number;
}

interface Bounds extends Style {
  grow?: number;
  center?: boolean;
  id?: string;
  disabled?: boolean;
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
export interface LayoutProps extends CustomProps {
  gap?: number;
  padding?: number;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end';
  children?: Tree;
}
export interface BoxProps extends CustomProps {
  padding?: number;
  kind?: 'single' | 'double' | 'round' | 'block' | 'heavy';
  title?: string;
  titleStyle?: Style;
  fillInside?: boolean;
  children?: Tree;
}
export interface TextProps extends CustomProps {
  align?: 'start' | 'center' | 'end';
  children?: Tree;
}
export interface SurfaceProps extends CustomProps {
  frame: Frame;
  children?: never;
}

interface Labeled extends Bounds {
  label?: string;
  children?: Tree;
}
export interface ButtonProps extends Labeled {
  onActivate?: Activate<undefined>;
}
export interface CheckboxProps extends Labeled {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: Change<boolean>;
}
export interface InputProps extends Bounds {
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
export interface ListProps extends Bounds {
  children?: never;
  items: readonly Item[];
  selected?: number;
  defaultSelected?: number;
  selectedStyle?: Style;
  onChange?: Change<number>;
  onActivate?: Activate<number>;
}
export interface ProgressProps extends Bounds {
  children?: never;
  value: number;
}
export interface StatusProps extends Labeled {
  align?: 'start' | 'center' | 'end';
}

export namespace JSX {
  type Element = ViewNode;
  type ElementType = keyof IntrinsicElements | Component<never>;
  interface ElementChildrenAttribute { children: unknown }
  interface IntrinsicAttributes { key?: Key }
  interface IntrinsicElements {
    box: BoxProps;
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

export function Fragment(props: { children?: Tree }): Tree;
export function createElement(type: 'row' | 'column', props?: LayoutProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'button', props?: ButtonProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'checkbox', props?: CheckboxProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'status', props?: StatusProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'input', props?: InputProps | null): ViewNode;
export function createElement(type: 'menu' | 'list' | 'tabs', props: ListProps): ViewNode;
export function createElement(type: 'progress', props: ProgressProps): ViewNode;
export function createElement(type: 'box', props?: BoxProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'text', props?: TextProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'surface', props: SurfaceProps): ViewNode;
export function createElement<P extends object>(
  type: Component<P>, props: P & JSX.IntrinsicAttributes, ...children: Tree[]
): ViewNode;
export function createElement(type: Component<{}>, props?: null, ...children: Tree[]): ViewNode;
export function normalize(tree: Tree): (NormalizedNode | string)[];
