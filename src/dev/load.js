import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

// A new worker also gives transitive ESM imports a fresh module cache.
export async function loadApp({entry,exportName},files) {
  const url = pathToFileURL(entry).href;
  if (files && !files.has(url)) throw Error('Include the preview entry in the project under src/.');
  if (files || /\.(?:[jt]sx|ts)$/.test(entry)) register('./jsx-loader.js',import.meta.url,{data:files});
  const namespace = await import(url);
  const fn = namespace[exportName];
  if (typeof fn !== 'function') throw new Error('Expected a function exported as ' + exportName);
  return fn;
}
