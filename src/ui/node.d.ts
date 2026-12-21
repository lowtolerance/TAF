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
  key?: Key;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface BoxProps extends Bounds {
  kind?: 'single' | 'double' | 'round' | 'block' | 'heavy';
  title?: string;
  titleStyle?: Style;
  fillInside?: boolean;
  children?: Tree;
}
export interface TextProps extends Bounds {
  align?: 'start' | 'center' | 'end';
  children?: Tree;
}
export interface SurfaceProps extends Bounds {
  frame: Frame;
  children?: never;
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
export function createElement(type: 'box', props?: BoxProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'text', props?: TextProps | null, ...children: Tree[]): ViewNode;
export function createElement(type: 'surface', props: SurfaceProps): ViewNode;
export function createElement<P extends object>(
  type: Component<P>, props: P & JSX.IntrinsicAttributes, ...children: Tree[]
): ViewNode;
export function createElement(type: Component<{}>, props?: null, ...children: Tree[]): ViewNode;
export function normalize(tree: Tree): (NormalizedNode | string)[];
