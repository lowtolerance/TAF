// Keep the picker usable with just Node and an unbuilt checkout.
import {readFileSync, readdirSync} from 'node:fs';
const load = path => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const ids = new Set();
export const widgets = ['desktop', 'portable'].flatMap(target => {
  const list = JSON.parse(load(target + '/catalog.json'));
  const files = new Set(readdirSync(new URL(target + '/',import.meta.url)).filter(f => f.endsWith('.jsx')));
  const entries = list.map(item => {
    const {id, symbol, keys} = item;
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || ids.has(id) || !files.delete(id + '.jsx') ||
        !Array.isArray(keys) || !keys.length) throw Error('Invalid example ' + id);
    ids.add(id);
    const path = target + '/' + id + '.jsx';
    const source = load(path);
    const anchor = item.name.toLowerCase().replaceAll(' ', '-');
    const record = {...item, target, path, source, anchor};
    if (target === 'desktop') {
      // Keep the standalone component separate from the runView demonstration.
      const start = source.indexOf('/**');
      const split = source.lastIndexOf('/**', source.indexOf('export default function demo('));
      if (start < 0 || split < start || !source.includes('export function ' + symbol + '(') ||
          source.slice(0,start).trim() !== "import { runView } from '@lowtolerance/taf';")
        throw Error('Expected one standalone component and a demo in ' + path);
      record.component = source.slice(start, split).trimEnd() + '\n';
      record.usage = "import { runView } from '@lowtolerance/taf';\nimport { " + symbol +
        " } from './widgets/" + id + ".js';\n\n" + source.slice(split);
    }
    return record;
  });
  if (files.size) throw Error('Missing catalog entry in ' + target);
  return entries;
});
