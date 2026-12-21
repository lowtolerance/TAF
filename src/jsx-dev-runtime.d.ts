import type { JSX, Key, ViewNode } from './ui/node.js';
export { Fragment, type JSX } from './ui/node.js';

export function jsxDEV(
  type: JSX.ElementType,
  props: object | null,
  key?: Key,
  isStaticChildren?: boolean,
  source?: { fileName: string, lineNumber: number, columnNumber: number },
  self?: unknown,
): ViewNode;
