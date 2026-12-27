import { descend, renderComponent, useContainerSize } from './components.js';
import { matchesSize } from './responsive.js';

function select(size,{children,otherwise=null,...query}) {
  return matchesSize(size,query) ? children : otherwise;
}

export function ContainerQuery(props) {
  return select(useContainerSize(),props);
}

// Views are descriptions. Components run only when the app draws the tree.
export function Fragment({ children }) {
  return children;
}

// Transparent in stateless draw() and normalize(). The interactive layout
// collects declarations during this same traversal, without another render.
export function Timeline({children}) {
  return children;
}

export function createElement(type, props, ...children) {
  const { key, ...rest } = props ?? {};
  if (children.length) rest.children = children.length === 1 ? children[0] : children;
  return { type, props: rest, key };
}

const tags = new Set([
  'stack', 'container', 'layer', 'box', 'text', 'surface', 'row', 'column', 'form', 'formError', 'editor', 'table',
  'button', 'checkbox', 'input', 'menu', 'list', 'tabs', 'progress', 'status',
]);

function append(value, output, timelines, owner, cursor, index, geometry) {
  if (value == null || typeof value === 'boolean') return;
  if (typeof value === 'string' || typeof value === 'number') {
    output.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    const array = cursor && descend(cursor, Array, null, index);
    for (let i = 0; i < value.length; i++) append(value[i], output, timelines, owner, array, i, geometry);
    return;
  }
  if (typeof value.then === 'function') {
    // Report one synchronous error even if an accidental async component
    // returns a rejected promise after draw has unwound.
    if (value instanceof Promise) value.catch(() => {});
    throw new TypeError('TAF components must be synchronous');
  }
  if (typeof value !== 'object' || !value.props || typeof value.props !== 'object') {
    throw new TypeError('Expected a TAF element, array or literal text');
  }

  const { type, props, key, source } = value;
  try {
    const child = cursor && descend(cursor, type, key, index);
    if (type === Timeline && timelines) {
      if (timelines.length >= 64) throw RangeError('Too many timelines');
      owner = {props, ids:new Set(), parent:owner};
      timelines.push(owner);
    }
    if (typeof type === 'function') {
      const result = type===ContainerQuery && !child && geometry
        ? select(geometry.size,props) : renderComponent(type,props,source,child);
      return append(result, output, timelines, owner, child, 0, geometry);
    }
    if (!tags.has(type)) {
      throw new TypeError(`Unsupported TAF element: ${String(type)}`);
    }
    if (props.id && owner) {
      for (let scope = owner; scope; scope = scope.parent) scope.ids.add(props.id);
    }
    // A size boundary has no child-dependent intrinsic size. Resolve the
    // subtree exactly once, after its parent has distributed space.
    if (type === 'container' && geometry) {
      const expand = inner => {
        if (child) child.geometry = inner;
        const children = [];
        const tree = typeof props.children === 'function'
          ? createElement(ContainerContent,{render:props.children,size:inner.size,encoding:inner.encoding})
          : props.children;
        append(tree, children, timelines, owner, child, 0, inner);
        return children;
      };
      const node = {type,props:{...props,children:[]},key,expand};
      if (child?.debug) node.owner = child.owner;
      output.push(node);
      return;
    }
    const children = [];
    append(props.children, children, timelines, owner, child, 0, geometry);
    const node = {type, props:{...props,children}, key};
    if (child?.debug) node.owner = child.owner;
    output.push(node);
  } catch (error) {
    if (!source) throw error;
    const location = `${source.fileName}:${source.lineNumber}:${source.columnNumber}`;
    throw new TypeError(`${error?.message ?? error} at ${location}`, { cause: error });
  }
}

function ContainerContent({render,size,encoding}) { return render(size,encoding); }

export function normalize(tree, timelines, components, geometry) {
  if (components) components.geometry = geometry;
  const output = [];
  append(tree, output, Array.isArray(timelines) ? timelines : undefined, undefined, components, 0, geometry);
  return output;
}
