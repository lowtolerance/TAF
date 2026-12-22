import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

// A new worker also gives transitive ESM imports a fresh module cache.
export async function loadApp({entry,exportName}) {
  if (/\.[jt]sx$/.test(entry)) register('./jsx-loader.js',import.meta.url);
  const namespace = await import(pathToFileURL(entry).href);
  const fn = namespace[exportName];
  if (typeof fn !== 'function') throw new Error('Expected a function exported as ' + exportName);
  return fn;
}
