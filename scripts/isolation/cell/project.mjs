// The supervisor creates a fresh guest for each phase. The rebuild guest
// runs only the SDK compiler and bundler. No project module is imported.
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {packageProject,qualifyProject} from '@lowtolerance/taf/dev';

const {expected}=JSON.parse(readFileSync('control.json'));
const {files,archive}=JSON.parse(readFileSync('submission.json'));
const directory=mkdtempSync(join(tmpdir(),'taf-intake-'));
const sdk=join(directory,'node_modules/@lowtolerance/taf');
mkdirSync(sdk,{recursive:true});
for (const file of ['src','package.json']) cpSync(file,join(sdk,file),{recursive:true});
cpSync('node_modules/typescript',join(directory,'node_modules/typescript'),{recursive:true});
cpSync('src/dev/templates/jsx/tsconfig.json',join(directory,'tsconfig.json'));
writeFileSync(join(directory,'package.json'),'{"private":true,"type":"module"}');
const assets=[];
for (const [name,base64] of files) {
  const path=join(directory,name);
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,Buffer.from(base64,'base64'),{flag:'wx'});
  if (name.startsWith('assets/')) assets.push(name);
}
const options={directory,assets,target:'1.4.0'};
const digest=createHash('sha256').update(Buffer.from(archive,'base64')).digest('hex');
const bundle=expected==='rebuild' ? packageProject(options) : (await qualifyProject(options)).bundle;
if (bundle.sha256!==digest) process.exit(72);
process.exitCode=78;
