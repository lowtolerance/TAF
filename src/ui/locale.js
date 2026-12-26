import {createContext, useContext} from './components.js';
import {createElement} from './node.js';
import {measure, clip} from '../term/measure.js';

// Scope language to the mounted subtree. No current caller or locale is global.
const scope = createContext(undefined);
export const LocaleProvider = scope.Provider;

export function useLocale() {
  const locale = useContext(scope);
  if (!locale || typeof locale.text !== 'function') throw TypeError('Expected a LocaleProvider with a createLocale value');
  return locale;
}

export function LocalizedText({message, values, maxCells, encoding = 'utf8', ...props}) {
  const locale = useLocale();
  const full = locale.text(message,values);
  const text = maxCells === undefined ? full : clip(measure(full,{encoding,width:'grapheme'}),maxCells);
  return createElement('text',{language:locale.locale,accessibleLabel:full,...props},text);
}
