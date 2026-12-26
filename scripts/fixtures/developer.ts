// External consumer checks for the two opt-in, Node-only developer entry points.
import {apiIndex, previewProject, packageProject, buildProject, testProject, validateProject, scaffold} from '@lowtolerance/taf/dev';
import {captureApp, createTestClock, type CaptureStep} from '@lowtolerance/taf/testing';
import {runView,createElement as h,Button,type ViewHost} from '@lowtolerance/taf';

export async function rehearsal(folder:string) {
  const directory = scaffold(folder,'tsx');
  const manifest = validateProject({directory,target:'1.4.0'});
  const preview = await previewProject({directory,inspect:true,size:'40x14'});
  try {
    const steps:CaptureStep[] = [{resize:[80,25]},{key:'enter'}];
    const app = (ui:ViewHost) => runView<number>(ui,({exit}) =>
      h(Button,{onActivate:()=>exit(1)},'Finish'));
    const snapshot = await captureApp(app,{clock:createTestClock(),profile:'ansi',steps});
    const result:number|undefined = snapshot.result;
    const byteCount = Buffer.from(snapshot.wireBase64,'base64').length;
    const {entry} = buildProject({directory});
    if (!testProject({directory}).passed) throw Error('Verification failed');
    const {sha256} = packageProject({directory,target:'1.4.0'});
    return {manifest,entry,sha256,result,byteCount,modules:apiIndex().modules.length};
  } finally { await preview.close(); }
}
