import {samples} from './samples.js';
import { ProjectError } from './compiler.js';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const manifest = JSON.parse(readFileSync(join(root,'package.json'),'utf8'));

function npm(cwd, args) {
  const cli = process.env.npm_execpath || join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  const useNode = existsSync(cli) && /npm-cli\.js$/.test(cli);
  return execFileSync(useNode ? process.execPath : 'npm', [
    ...(useNode ? [cli] : []), ...args, '--ignore-scripts','--no-audit','--no-fund','--no-update-notifier',
  ], {cwd,encoding:'utf8',stdio:['ignore','pipe','inherit']});
}

const basic = `import { createElement as h, runView, createProgressiveTheme, themes } from '@lowtolerance/taf'
import { hex } from '@lowtolerance/taf/term/screen'

const theme = createProgressiveTheme({
  ansi16: {...themes.ocean, focus:{fg:0, bg:6}},
  indexed256: {title:{fg:87}, focus:{bg:80}},
  truecolor: {title:{fg:hex('#72f6ff')}, focus:{bg:hex('#45cfca')}}
})

export default function app(ui) {
  let count = 0
  return runView(ui, ({exit}) =>
    h('box', {center:true, title:'Hello TAF', w:Math.min(34,ui.cols), padding:ui.rows>=9 ? 1 : 0},
      h('column', {gap:1},
        h('text', {align:'center'}, 'Count  ' + count),
        h('button', {onActivate:() => { count++ }}, 'Increment'),
        h('button', {onActivate:() => exit(count)}, 'Quit'))),
    {pointer:true, theme:theme(ui.capabilities)})
}
`;

// Pack the actual installed framework. The starter can be moved, archived
// and installed offline independently of the checkout or a registry release.
export function scaffold(folder, template = 'basic', {offline=false}={}) {
  if (typeof offline!=='boolean') throw TypeError('Expected a boolean offline policy.');
  if (!['basic','horizon','jsx','tsx','reader'].includes(template)) throw new Error('Choose basic, horizon, jsx, tsx or reader');
  if (!folder) throw new Error('Provide a new directory, for example taf create my-app');
  const dir = resolve(folder);
  const name = basename(dir).toLowerCase().replace(/[^0-9a-z-]+/g,'-').replace(/^-+|-+$/g,'') || 'taf-app';
  if (existsSync(dir)) throw new Error('Refusing to overwrite an existing directory: ' + dir);
  const stage = mkdtempSync(join(dirname(dir),'.taf-create-'));
  try {
    const vendor = join(stage,'vendor');
    mkdirSync(vendor);
    const [pkg] = JSON.parse(npm(root,['pack','--offline','--json','--pack-destination',vendor]));
    writeStarter(stage,name,template,pkg.filename);
    npm(stage, ['install','--package-lock','--include=dev',!offline && ['jsx','tsx'].includes(template) ? '--prefer-offline' : '--offline']);
    if (existsSync(dir)) throw new Error('Directory appeared during creation: ' + dir);
    renameSync(stage,dir);
    return dir;
  } catch (error) {
    rmSync(stage,{recursive:true,force:true});
    throw error;
  }
}

export function writeStarter(dir,name,template,filename) {
  const src = join(dir,'src');
  mkdirSync(src);
  const typed = ['jsx','tsx'].includes(template);
  const entry = typed ? 'src/app.'+template : 'src/app.js';
  const project = {
    name, version:'0.1.0', private:true, type:'module', engines:manifest.engines,
    scripts:{dev:'taf dev '+entry, start:'taf start '+entry},
    dependencies:{[manifest.name]:'file:vendor/'+filename},
  };
  if (typed) {
    const from = join(root,'src','dev','templates',template);
    const files = template === 'jsx' ? ['app.jsx','Counter.jsx'] : ['app.tsx','cues.ts'];
    for (const file of [...files,'check.mjs']) copyFileSync(join(from,file),join(src,file));
    copyFileSync(join(from,'taf.json'),join(dir,'taf.json'));
    copyFileSync(join(root,'src/dev/templates/AGENTS.md'),join(dir,'AGENTS.md'));
    project.files = ['AGENTS.md','taf.json','src','dist','tsconfig.json','vendor'];
    copyFileSync(join(root,'src/dev/templates/jsx/tsconfig.json'),join(dir,'tsconfig.json'));
    project.devDependencies = {typescript:manifest.devDependencies.typescript};
    Object.assign(project.scripts,{
      studio:'taf studio .', 'dev:hot':'taf dev '+entry+' --hot', build:'taf build', test:'taf test', capture:'taf capture', api:'taf api',
      qualify:'taf qualify --target 1.4.0 --progressive',
      validate:'taf validate --target 1.4.0', package:'taf package --target 1.4.0', packages:'taf packages', registry:'taf registry',
    });
  } else if (template === 'reader') {
    const from = join(root,'examples','reader');
    mkdirSync(join(src,'locales'));
    for (const file of ['en.json','es.json']) copyFileSync(join(from,'locales',file),join(src,'locales',file));
    for (const file of ['app.js','check.mjs']) copyFileSync(join(from,file),join(src,file));
    copyFileSync(join(from,'taf.json'),join(dir,'taf.json'));
    project.scripts.test = 'taf check && node --test src/check.mjs';
  } else if (template === 'horizon') copyFileSync(join(root,'examples/horizon/app.js'),join(dir,entry));
  else {
    writeFileSync(join(dir,entry),basic);
    copyFileSync(join(root,'src/dev/templates/basic/check.mjs'),join(src,'check.mjs'));
    project.scripts.test = 'node --test src/check.mjs';
  }
  writeFileSync(join(dir,'package.json'),JSON.stringify(project,null,2)+'\n');
  writeFileSync(join(dir,'.gitignore'),'node_modules/\n' + (typed ? 'dist/\n/taf-*.tgz\n*.trace.json\n' : ''));
  writeFileSync(join(dir,'README.md'),[
    '# '+name, '', 'Use Node.js '+manifest.engines.node.slice(2)+' or newer. Run `npm ci` after moving this folder.',
    'Keep the TAF archive in `vendor/` and the lockfile with your source.', '',
    'Run `npm run dev` and open the printed URL for a browser preview. Use `npm start` for a terminal session.',
    'Edit `'+entry+'` and save to restart the preview. A restart clears in-memory state.', '',
    typed ? [
      'Run `npm run studio` to browse this project. Use `-- --write` for source saves. Add `--trust-project` only to run trusted local code with developer privileges.',
      'Run `npx --no-install taf check --target 1.4.0` to validate the preview descriptor. Change the example ID and version in `taf.json` before distributing your own app.',
      'Use `npm run --silent qualify -- --key enter --json` to check plain text, all four visual tiers, narrow screens and grant withdrawal before bundling. Review visual quality separately. See AGENTS.md for API discovery and replay.',
      'Run `npm run validate` and `npm run package` to generate a local .tgz and its SHA-256 digest. Review the files and grants before installation.',
      'Review your own build with `npm run --silent packages -- plan install FILE --target 1.4.0 --store ../review-store --sha256 HEX --json`. Replace FILE and HEX with the archive and expected digest. Planning does not install anything. For third-party releases, verify the source and digest independently.',
      'Use `npm run --silent registry -- --help` to create or browse local snapshots. Verify snapshot digests independently and review each change before approval.',
      'Use `npm run --silent capture -- --profile ansi --key enter --json` to inspect a simulated caller and `npm run --silent api -- --json` for public names.',
      'Record a synthetic regression check with `npm run capture -- --key enter --record cue.trace.json`. Run `npm run capture -- --replay cue.trace.json` after editing. Use a new filename for each recording. Review inputs and frame text before sharing.',
      'Press Enter or click the first button. Press Tab and Enter to quit.',
      template === 'jsx' ? 'Edit `src/Counter.jsx` for the UI. CounterApp owns local state.' : 'Edit `src/cues.ts` for the cue list and update `src/check.mjs` to match.',
      'Run `npm run dev:hot -- --inspect` to check each edit before switching. Keep the same previewState ID and version for compatible changes. Use Restart to clear drafts. Use only synthetic data and trusted development services.',
      'Run `npm run dev -- --inspect` to see the component tree, hook names and keyboard focus.',
      'Run `npm test` to compile the app and check keyboard and mouse activation in memory.',
      'Use `npm run build` to compile JSX, then `npx --no-install taf start dist/app.js` to try the compiled entry without a JSX loader.',
    ].join('\n\n')
      : template === 'reader' ? 'Use `npm start -- --locale es` for Spanish. Edit the JSON packs in `src/locales`. Press N for the next bulletin, P for text mode and Q to quit. Run `npm test` to validate taf.json and exercise both presentations offline. Change the example ID before registering with a host.'
      : template === 'horizon' ? 'Press Left or Right to change scenes, Space to pause, H to toggle labels and Q to quit.'
      : 'Press Enter to increment the counter. Press Tab and Enter to quit. Run `npm test` for progressive keyboard checks across three sizes.', '',
    'This development server runs trusted local code. Keep it on a private machine.', '',
  ].join('\n'));
}

export const examples = [
  ['SQLite','sqlite/app.js','default','database'],
  ['Horizon','horizon/app.js','default','sunset'],
  ['Signal Atlas','signal-atlas.js','atlas','radio'],
  ['Logbook','logbook/app.js','logbook','book'],
  ['Checklist','checklist/app.js','checklist','check'],
  ['Office','office/app.js','default','code'],
  ['Stepdeck','stepdeck/app.js','default','code'],
  ['Catalog','catalog/app.js','default','code'],
  ['TinyCode','tinycode/gallery.js','gallery','code'],
  ['TAF Studio','studio/app.js','default','code'],
  ...samples.map(([name,folder])=>[name,folder+'/app.js','default','code']),
].map(([name,path,exportName,icon]) => ({
  name, entry:join(root,'examples',path), path:'examples/'+path, exportName, icon,
}));

export function sourceEntry(directory, entry) {
  const path = entry ?? ['src/app.js','src/app.jsx','src/app.tsx','src/app.ts'].find(p=>existsSync(resolve(directory,p)));
  if (!path || !statSync(resolve(directory,path),{throwIfNoEntry:false})?.isFile())
    throw new ProjectError('TAF_ENTRY','Missing app entry. Supply an app file or create src/app.js, src/app.jsx, src/app.tsx or src/app.ts.');
  return resolve(directory,path);
}
