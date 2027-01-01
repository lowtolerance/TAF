import {samples} from './samples.js';
// Local Node host. A Studio view receives only the operations selected at
// startup. Never resolve a project import to browse its sources.
import {setImmediate as turn} from 'node:timers/promises';
import {replayBatch} from './scheduling.js';
import {previewFrame} from './preview.js';
import {readFileSync} from 'node:fs';
import {basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  buildProject, captureProject, openPreviewSession, openProjectSources, qualifyProject, testProject, validateProject,
} from '@lowtolerance/taf/dev';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';

// Replay common demonstration commands once per concurrent group. Only
// public, deterministic sample inputs can enter this table. Never retain a
// completed replay or pass the first caller's signal to the shared capture.
const pending=new Map();
async function gallery(folder,capture,{profile,cols,rows,reducedMotion,steps},signal) {
  signal?.throwIfAborted();
  const options={profile,cols,rows,reducedMotion,steps,seed:42,debug:true};
  const run=async options=>{
    const report=await capture(options);
    return {report,frame:previewFrame(report)};
  };
  const demo=steps.length<=32 && steps.every(step=>Object.keys(step).length===1 &&
    (step.key==='enter' || step.key==='tab' || step.advance==='frame' ||
      (Number.isInteger(step.advance) && step.advance>0 && step.advance<=1000)));
  if (!demo) return run({...options,signal});
  const key=JSON.stringify([folder,profile,cols,rows,reducedMotion,steps]);
  let group=pending.get(key);
  if (!group) {
    if (pending.size>=32) return run({...options,signal});
    group={count:0,work:run(structuredClone(options)).finally(()=>pending.delete(key))};
    pending.set(key,group);
  }
  if (group.count>=256) return run({...options,signal});
  // Limit the number of outer Studio draws released in one turn. Independent
  // profile and motion groups can all become ready during the same burst.
  if (group.count && group.count%replayBatch()===0)
    group.work=group.work.then(async value=>{await turn();return value;});
  group.count++;
  const value=await group.work;
  signal?.throwIfAborted();
  if (group.count===1) return value;
  // prepareFrame returns a frozen frame. Keep the raw capture private.
  const {frame,...metadata}=value.report;
  // The four cell planes contain only strings and numbers. Copy them in
  // bulk and deep-clone the smaller nested inspector and event records.
  const {ch,fg,bg,at,...geometry}=frame;
  const report=structuredClone({...metadata,frame:geometry});
  Object.assign(report.frame,{ch:ch.slice(),fg:fg.slice(),bg:bg.slice(),at:at.slice()});
  return {frame:value.frame,report};
}

function projectTarget(directory) {
  // Keep the existing Studio target for compatible projects. Only retry
  // descriptor validation, never a build, a test or a package operation.
  try {
    return {manifest:validateProject({directory,target:'1.4.0'}),target:'1.4.0'};
  } catch (error) {
    if (error.code!=='TAF_MANIFEST') throw error;
    return {manifest:validateProject({directory,target:'1.5.0'}),target:'1.5.0'};
  }
}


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
  const physics = folder==='physics-lab';
  const sources = folder==='game-studio' ? ['app.js','art.js','desk.js','panel.js','page.js'] : physics ?
    ['app.js','lab.js','inspector.js','replay.js','breach.js','ride.js','track.js','yard.js','foundry.js','undertow.js','harbor.js','skyline.js','prediction.js','city.js','stage.js','panel.js'] :
    [['bitmap','scene3d','lantern-run'].includes(folder) ? 'app.js' : 'app.jsx'];
  const files = sources.map(source=>folder+'/'+source);
  return {
    name,mode:'Samples',samples:samples.map(([label])=>label),index,physics,
    files:files.slice(),
    read(name=files[0]) {
      const source=sources[files.indexOf(name)];
      if (!source) throw Error('Unknown sample source');
      return {text:readFileSync(new URL(source,url),'utf8').replaceAll('\r\n','\n')};
    },
    capture,
    // Workbench uses wall time. Only these deterministic samples opt in.
    ...(['light-table','harbor'].includes(folder) && {
      preview:(options,signal)=>gallery(folder,capture,options,signal),
    }),
    live:options=>openPreviewSession({...options,entry}),
    async test() {
      const lines = [];
      if (folder==='lantern-run') {
        const {findPath}=await import(url);
        const result=findPath();
        if (result.status!=='solved') throw Error('No verified route in the search budget');
        lines.push('Route verified on a fresh run in '+result.route.ticks+' ticks. V replays it in the game.');
      }
      for (const profile of ['ansi','web']) {
        const keys=physics ? ['p','i','n'] : ['tab'];
        const result = await capture({profile,cols:80,rows:25,reducedMotion:true,inspect:true,seed:42,
          steps:[...keys.map(key=>({key})),{resize:[72,23]}]});
        assertCleanCapture(result);
        assertAccessible(result);
        if (physics && !result.semantics.some(s=>!s.masked && /Inspector\. Tick 1\./i.test(s.label)))
          throw Error('Expected one inspected physics tick.');
        lines.push(profile+(physics?'  Physics step':'  Tab')+', resize and cleanup passed');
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
    // Resolve against this project's installed runtime on each F4 review.
    // Browsing and editing never need to load the optional analyzer.
    async sdk() {
      const {resolveProjectSDK}=await import('@lowtolerance/taf/ai/copilot');
      return resolveProjectSDK(directory);
    },
    validate() {
      // Check link policy again, then use the same raw bytes and size
      // checks as the CLI. Editor newline normalization must not affect it.
      if (!files.list().includes('taf.json')) throw Error('Expected an ordinary taf.json in this project.');
      const {manifest:m,target} = projectTarget(directory);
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
          const {clock,openAudio,display,...compatible}=options;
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
        const {target} = projectTarget(directory);
        const {checks,bundle,captures} = await qualifyProject({directory,target,size:cols+'x'+rows});
        return [checks.join(' > '),...captures.map(c=>c.profile+'  '+c.cols+'x'+c.rows+'  '+(c.motion??'static')),
          bundle.file,bundle.files+' files  /  '+bundle.size+' bytes','SHA-256',bundle.sha256,'Local archive only'];
      },
    },
  };
}
