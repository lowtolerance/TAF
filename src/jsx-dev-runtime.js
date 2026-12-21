import { jsx } from './jsx-runtime.js';
export { Fragment } from './ui/node.js';

export function jsxDEV(type, props, key, _staticChildren, source) {
  const element = jsx(type, props, key);
  if (source?.fileName) Object.defineProperty(element, 'source', { value: source });
  return element;
}
