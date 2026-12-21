import { createElement } from './ui/node.js';
export { Fragment } from './ui/node.js';

export function jsx(type, props, key) {
  const element = createElement(type, props);
  // A spread following an explicit key can supply its own key. For the
  // reverse order TypeScript emits createElement with the final props.
  if (element.key === undefined) element.key = key;
  return element;
}

export { jsx as jsxs };
