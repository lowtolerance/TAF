import {appDir,buildApps} from '../embedded/portable.mjs';
import {fileURLToPath} from 'node:url';

const apps=buildApps();
const name=process.argv[2];
if (!name) console.log('Compiled for desktop and device:',apps.join(', '));
else {
  if (process.argv.length!==3 || !apps.includes(name)) throw Error('Choose '+apps.join(', '));
  process.argv.splice(2,Infinity,'start',fileURLToPath(new URL(name+'.js',appDir)));
  await import('../src/dev/cli.js');
}
