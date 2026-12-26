import { createElement } from './node.js';

// Use ordinary TAF focus and activation on every transport.
export function Link({id, navigation, to, children, onError}) {
  return createElement('button', {id, label:children, onActivate() {
    navigation.open(to).catch(onError);
  }});
}
