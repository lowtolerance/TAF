import { createElement } from './node.js';

// Waiting here keeps runView from starting a competing input read while
// authorization is pending or a nested application owns the terminal.
export function Link({id, navigation, to, children, onError, onUnavailable, ...button}) {
  return createElement('button', {...button, id, label:children, async onActivate() {
    try {
      if (!await navigation.open(to)) await onUnavailable?.();
    } catch (error) {
      if (!onError) throw error;
      await onError(error);
    }
  }});
}
