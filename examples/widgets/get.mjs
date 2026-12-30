import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {widgets} from './catalog.mjs';

const [id, dir='.', ...extra] = process.argv.slice(2);
const item = widgets.find(w => w.id === id);
if (!id || id === '--list') {
  for (const w of widgets) console.log(w.id.padEnd(18), w.target.padEnd(9), w.summary);
} else if (!item || extra.length) {
  console.error('Usage: node examples/widgets/get.mjs ID [DIRECTORY]   or   --list');
  process.exitCode = 1;
} else {
  const path = resolve(dir, id + '.jsx');
  mkdirSync(dir, {recursive:true});
  try {
    writeFileSync(path, item.source, {flag:'wx'});
    console.log(path);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    console.error('Keeping existing file ' + path);
    process.exitCode = 1;
  }
}
