import type { JSX, Key, ViewNode } from './ui/node.js';
export { Fragment, type JSX } from './ui/node.js';

export function jsx(type: JSX.ElementType, props: object | null, key?: Key): ViewNode;
export { jsx as jsxs };
