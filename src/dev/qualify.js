import {resolve} from 'node:path';
import {digest,PackageError} from '../packages/files.js';
import {validateStep} from '../testing/capture.js';
import {assertAccessible,assertCleanCapture,snapshotCapture} from '../testing/index.js';
import {prepareBundle,source} from './bundle.js';
import {capture,loadTrace,pair,progressiveProject} from './capture.js';
import {runTests,validateProject} from './checks.js';
import {compile,ProjectError,writeBuild} from './compiler.js';

function inputs(size,keys,replay) {
  try {
    validateStep({resize:pair(size,'x')},{});
    if (!Array.isArray(keys) || keys.length>1024 ||
        (replay!==undefined && (typeof replay!=='string' || !replay))) throw TypeError();
    return Array.from(keys,value=>{
      validateStep({key:value},{});
      return {kind:'option',name:'key',value};
    });
  } catch {
    throw new ProjectError('TAF_OPTIONS','Choose 1x1 to 300x120, up to 1024 keyboard steps and an optional trace path.');
  }
}

function drift() {
  return new ProjectError('TAF_DRIFT','The tested build or its package inputs changed during qualification.');
}

// Compare only the current emit. Existing unrelated files must neither enter
// the archive nor get removed from the developer's working directory.
function checkOutput(directory,files,descriptor) {
  try {
    if (!source(directory,'taf.json',8192).equals(descriptor)) throw drift();
    for (const [name,code] of files) {
      const expected = Buffer.from(code);
      if (!source(directory,name,expected.length).equals(expected)) throw drift();
    }
  } catch { throw drift(); }
}

function summarize(result) {
  const {profile,cols,rows,wireBase64,inspector} = result;
  assertCleanCapture(result);
  assertAccessible(result);
  const motion = inspector?.motion?.mode;
  if (motion && !['reduced','off'].includes(motion))
    throw new ProjectError('TAF_ACCESSIBILITY','Expected reduced or disabled motion.');
  return {profile,cols,rows,wireBytes:Buffer.byteLength(wireBase64,'base64'),
    frameSha256:digest(JSON.stringify(snapshotCapture(result))),motion:motion ?? null};
}

// Qualification is a compact local report. For glyphs and debug history use
// capture --replay directly with a reviewed synthetic recording.
function failure(error,stage,completed) {
  let problem;
  const evidence = {stage,completed};
  if (stage==='replay' && error instanceof ProjectError && error.code==='TAF_REPLAY') {
    const {step,diff} = error.evidence;
    problem = new ProjectError('TAF_REPLAY','Recording failed at step '+step+'.');
    evidence.step = step;
    if (diff) {
      const {changedCells,cells,changedSemantics,semanticIndices} = diff;
      evidence.diff = {changedCells,cells:cells.map(({col,row})=>({col,row})),changedSemantics,semanticIndices,
        cursorChanged:!!diff.cursor,sizeChanged:!!diff.size,wireChanged:!!diff.wire};
    }
  } else if (error instanceof ProjectError) problem = error;
  else if (error instanceof PackageError || stage==='package')
    problem = new ProjectError('TAF_PACKAGE','Check the manifest file, selected assets, archive limits and existing versions.');
  else if (['ansi','web','replay'].includes(stage)) {
    const code = ['TAF_ACCESSIBILITY','TAF_CAPTURE_LIFECYCLE'].includes(error?.code) ? error.code : 'TAF_CAPTURE';
    problem = new ProjectError(code,'Capture checks failed during '+stage+'.');
  } else problem = new ProjectError('TAF_QUALIFY','Qualification failed during '+stage+'.');
  return Object.assign(problem,{evidence});
}

export async function qualifyProject(options={}) {
  const checks = [];
  let stage = 'options';
  function next(name) {
    checks.push(stage);
    stage = name;
  }
  try {
    const names = ['directory','target','size','keys','replay','assets','progressive'];
    if (!options || typeof options!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(options)) ||
        Reflect.ownKeys(options).some(k=>!names.includes(k)))
      throw new ProjectError('TAF_OPTIONS','Unknown qualification option. Check directory, target, size, keys, replay, assets and progressive.');
    const {directory:folder=process.cwd(),target='1.3.0',size='80x25',keys=[],replay,assets:requested=[],progressive=false} = options;
    if (typeof folder!=='string' || !folder || !Array.isArray(requested))
      throw new ProjectError('TAF_OPTIONS','Choose a project folder and an array of named assets.');
    const directory = resolve(folder);
    const assets = [...requested];
    const tokens = inputs(size,keys,replay);
    if (typeof progressive!=='boolean' || (progressive && tokens.length>1023))
      throw new ProjectError('TAF_OPTIONS','Use a boolean progressive option and up to 1023 progressive keys.');
    const baseline = replay===undefined ? undefined : loadTrace(resolve(directory,replay));
    next('manifest');
    const manifest = validateProject({directory,target});
    const descriptor = source(directory,'taf.json',8192);
    next('build');
    const files = compile(directory);
    const build = writeBuild(directory,files);
    // Bind the manifest, exact asset set and emitted bytes before any tests.
    // Nothing is written to an archive path until all checks have passed.
    const initial = prepareBundle({directory,target,files,assets}).sha256;
    next('tests');
    if (!runTests(directory,build).passed) throw new ProjectError('TAF_TESTS','Project tests failed.');
    checkOutput(directory,files,descriptor);
    const captures = [];
    for (const profile of ['ansi','web']) {
      next(profile);
      const flags = {profile,size,seed:'42','reduced-motion':true,inspect:true};
      const result = await capture(build.entry,flags,tokens,directory);
      captures.push(summarize(result.capture));
      checkOutput(directory,files,descriptor);
    }
    let parity;
    if (progressive) {
      next('progressive');
      parity = await progressiveProject(build.entry,directory,tokens);
      checkOutput(directory,files,descriptor);
    }
    let trace;
    if (baseline) {
      next('replay');
      const result = await capture(build.entry,{replay,inspect:true},[],directory,baseline);
      assertCleanCapture(result.capture);
      trace = result.trace;
    }
    next('package');
    checkOutput(directory,files,descriptor);
    const final = prepareBundle({directory,target,files:compile(directory),assets});
    if (initial!==final.sha256) throw drift();
    const bundle = final.save();
    checks.push(stage);
    return {schema:1,target,manifest,build,checks,captures,...(parity && {progressive:parity}),...(trace && {trace}),bundle};
  } catch (error) { throw failure(error,stage,checks); }
}
