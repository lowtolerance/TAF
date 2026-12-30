// External consumer checks for the two opt-in, Node-only developer entry points.
import {captureProject,openPreviewSession,openProjectSources,debugSession, formatDebug, type DebugReport, apiSpec, qualifyProject, type QualificationReport, apiIndex, previewProject, packageProject, buildProject, testProject, validateProject, scaffold} from '@lowtolerance/taf/dev';
import {captureApp, createTestClock, type CaptureStep, recordApp, replayApp, assertAccessible,
  assertSnapshot, snapshotCapture, diffSnapshots, assertCleanCapture, assertCaptureBudget,
  summarizeCaptures, createTestRandom, type InteractionTrace} from '@lowtolerance/taf/testing';
import {scopeApplication} from '@lowtolerance/taf/runtime';
import type {TerminalSession} from '@lowtolerance/taf/session';
import {runView,createElement as h,Button,type ViewHost} from '@lowtolerance/taf';

export function inspectCaller(session:TerminalSession) {
  const recorder = debugSession(session,{capacity:32,budgetMs:20});
  recorder.step(1);
  recorder.log('info','START');
  recorder.settle();
  recorder.close();
  const sample:DebugReport = recorder.snapshot();
  return formatDebug(sample);
}

export async function rehearsal(folder:string) {
  const directory = scaffold(folder,'tsx',{offline:true});
  const manifest = validateProject({directory,target:'1.4.0'});
  const preview = await previewProject({directory,hot:true,debug:true,inspect:true,size:'40x14'});
  try {
    const steps:CaptureStep[] = [{resize:[80,25]},{key:'enter'}];
    const app = (ui:ViewHost) => runView<number>(ui,({exit}) =>
      h(Button,{onActivate:()=>exit(1)},'Finish'));
    const snapshot = await captureApp(app,{clock:createTestClock(),profile:'ansi',steps,debug:true});
    const result:number|undefined = snapshot.result;
    const byteCount = Buffer.from(snapshot.wireBase64,'base64').length;
    const {trace, capture} = await recordApp(app,{next:(_,i)=>i===0 ? {key:'enter'} : undefined,
      inspect:true,reducedMotion:true,seed:1});
    const stored:InteractionTrace = trace;
    const replay = await replayApp(app,stored,{debug:true});
    if (replay.debug) formatDebug(replay.debug);
    assertCleanCapture(replay);
    assertAccessible(capture,{actions:['Finish'],motion:'reduced'});
    const expected = snapshotCapture(capture);
    const actual = snapshotCapture(replay);
    assertSnapshot(expected,actual);
    const changes:number = diffSnapshots(expected,actual).changedCells;
    const summary = summarizeCaptures([capture,replay]);
    assertCaptureBudget([capture,replay],{overflows:0,flushes:8});
    const sample = createTestRandom(2)();
    const {entry} = buildProject({directory});
    if (!testProject({directory}).passed) throw Error('Verification failed');
    const {sha256} = packageProject({directory,target:'1.4.0'});
    const report:QualificationReport = await qualifyProject({directory,target:'1.4.0',keys:['enter']});
    if (report.bundle.sha256!==sha256 || !apiSpec({component:'button'}).components[0].properties.onActivate) throw Error('Invalid contracts');
    return {manifest,entry,sha256,result,byteCount,summary,changes,sample,modules:apiIndex().modules.length};
  } finally { await preview.close(); }
}

export async function embedded(directory:string, signal:AbortSignal) {
  const sources = openProjectSources({directory,writable:true,assets:['assets/help.md']});
  const app = scopeApplication(async ui=>(await ui.key()).name,signal);
  const path = sources.list()[0];
  const item = sources.read(path);
  sources.save(path,item);
  const trace = await captureProject({directory,profile:'ansi',debug:true,hosted:true,signal,steps:[{key:'tab'}]});
  assertCleanCapture(trace);
  const preview = await openPreviewSession({directory,signal,inspect:true,hosted:true,
    onFrame({frame,semantics}) {
      if (!frame.cols || !semantics.length) throw Error('Expected a visible view');
    }});
  try {
    preview.key({name:'enter'});
    preview.resize(40,14);
  } finally { await preview.close(); }
  return preview.finished;
}
