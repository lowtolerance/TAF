// Local Node host. A Studio view receives only the operations selected at
// startup. Never resolve a project import to browse its sources.
import {readFileSync} from 'node:fs';
import {basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  buildProject, captureProject, openPreviewSession, openProjectSources, qualifyProject, testProject, validateProject,
} from '@lowtolerance/taf/dev';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';

const target = '1.4.0';
const samples = [
  ['Light Table','light-table'],
  ['Workbench','workbench'],
  ['Night Harbor','harbor'],
];

// The browser gallery gets only bundled examples. No path, command, file
// writer or project choice comes from URL parameters or terminal input.
export function referenceProject(index=0) {
  const [name,folder] = samples[index];
  const url = new URL('../'+folder+'/app.js',import.meta.url);
  const entry = fileURLToPath(url);
  const capture = async ({signal,...options})=>{
    signal?.throwIfAborted();
    const {default:app} = await import(url);
    return captureApp(app,options);
  };
  return {
    name,mode:'Samples',samples:samples.map(([label])=>label),index,
    files:[folder+'/app.jsx'], read:()=>({text:readFileSync(new URL(url.href+'x'),'utf8').replaceAll('\r\n','\n')}),
    capture,
    live:options=>openPreviewSession({...options,entry}),
    async test() {
      const lines = [];
      for (const profile of ['ansi','web']) {
        const result = await capture({profile,cols:80,rows:25,reducedMotion:true,inspect:true,seed:42,
          steps:[{key:'tab'},{resize:[72,23]}]});
        assertCleanCapture(result);
        assertAccessible(result);
        lines.push(profile+'  Tab, resize and cleanup passed');
      }
      return lines;
    },
  };
}

export function localProject({directory,trust=false,writable=false,previewOnly=false}) {
  directory = resolve(directory);
  if (previewOnly) writable = false;
  const files = openProjectSources({directory,writable});
  const names = files.list();
  const rank = name=>/^src\/app\.[jt]sx?$/.test(name) ? 0 : name.startsWith('src/') ? 1 : 2;
  return {
    name:basename(directory),previewOnly,mode:previewOnly?'Web preview':(trust===true?'Trusted':'Browse')+(writable?' + Write':''),
    files:names.sort((a,b)=>rank(a)-rank(b)), read:files.read,
    save:writable ? files.save : undefined,
    validate() {
      // Check link policy again, then use the same raw bytes and size
      // checks as the CLI. Editor newline normalization must not affect it.
      if (!files.list().includes('taf.json')) throw Error('Expected an ordinary taf.json in this project.');
      const m = validateProject({directory,target});
      return [m.id+'  '+m.version, 'Target TAF '+target, 'Entry '+m.entry,
        'Requires '+(m.requires.join(', ')||'none'),'Optional '+(m.optional.join(', ')||'none')];
    },
    ...trust===true && {
      capture:options=>captureProject({...options,directory}),
      async live(options) {
        try { return await openPreviewSession({...options,directory}); }
        catch (error) {
          // A pinned older SDK may reject the new option before opening
          // a worker. Never retry an application startup or runtime error.
          if (error.code!=='TAF_OPTIONS' || !options.clock) throw error;
          const {clock,...compatible}=options;
          return openPreviewSession({...compatible,directory});
        }
      },
    },
    ...trust===true && !previewOnly && {
      build:()=>buildProject({directory}).files,
      test() {
        const {passed,output} = testProject({directory});
        if (!passed) throw Object.assign(Error('Project tests failed.'),{code:'TAF_TESTS',output});
        return output.trim().split(/\r?\n/);
      },
      async qualify({cols,rows}) {
        const {checks,bundle,captures} = await qualifyProject({directory,target,size:cols+'x'+rows});
        return [checks.join(' > '),...captures.map(c=>c.profile+'  '+c.cols+'x'+c.rows+'  '+(c.motion??'static')),
          bundle.file,bundle.files+' files  /  '+bundle.size+' bytes','SHA-256',bundle.sha256,'Local archive only'];
      },
    },
  };
}
