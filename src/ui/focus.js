import {createElement} from './node.js';
import {groupKey} from './focus-group.js';

export function FocusScope({id, as = 'column', arrows, ...props}) {
  if (typeof id !== 'string' || !id || id.startsWith('@'))
    throw TypeError('FocusScope requires a stable id');
  if (as !== 'row' && as !== 'column') throw TypeError('Expected a row or column');
  if (arrows !== undefined && arrows !== 'horizontal' && arrows !== 'vertical')
    throw TypeError('Expected horizontal or vertical arrow navigation');
  return createElement(as, {...props, id, focusable:false, [groupKey]:arrows ?? 'none'});
}
