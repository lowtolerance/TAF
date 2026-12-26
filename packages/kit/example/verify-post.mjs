// Evidence for this synthetic fixture only. No transcripts, paths or host data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const sizes = [[32,10],[40,13],[80,25],[80,50],[115,40],[116,40],[120,40],[160,50],[220,64]];
const digest = data => createHash('sha256').update(data).digest('hex');
const version = url => JSON.parse(readFileSync(url)).version;
const report = {
  schema:1, fixture:'post', environment:[process.platform,process.arch,process.version],
  source:process.argv.includes('--installed') ? 'installed' : 'checkout',
  grants:[], transforms:[], observations:[],
};
try {
  const {recordApp,replayApp,assertAccessible,assertCleanCapture} = await import('@lowtolerance/taf/testing');
  const {default:post} = await import('./post.js');
  const core = new URL('../',import.meta.resolve('@lowtolerance/taf'));
  const kit = new URL('../',import.meta.url);
  report.versions = {core:version(new URL('package.json',core)),kit:version(new URL('package.json',kit))};
  report.sha256 = Object.fromEntries([
    [core,'src/ui/view.js'],[core,'src/ui/widgets.js'],[kit,'actions.js'],[kit,'split.js'],[kit,'example/post.js'],
  ].map(([base,file]) => [file,digest(readFileSync(new URL(file,base)))]));
  for (const profile of ['ansi','modern','web']) {
    for (const [cols,rows] of sizes) {
      const paired = cols >= 116;
      const observation = {profile,cols,rows};
      report.observations.push(observation);
      const {capture,trace} = await recordApp(post,{
        profile,cols,rows,reducedMotion:true,
        steps:[{key:'down'},{text:'p'},{key:'f2'},{key:'down'},{key:'escape'}],
      });
      assertAccessible(capture,{focus:'Letters',actions:['Expand','Back']});
      assert.equal(capture.semantics.some(x => x.label === 'Activity'),paired);
      assert.match(capture.text,/Zero \/ Field recordings/);
      const wire = Buffer.from(capture.wireBase64,'base64');
      if (profile === 'ansi' && paired) assert.ok(wire.includes(0xb3)); // CP437 vertical
      if (profile === 'modern' && paired) assert.ok(wire.includes(Buffer.from('│')));
      assertCleanCapture(capture);
      assertCleanCapture(await replayApp(post,trace));
      Object.assign(observation,{paired,wireBytes:wire.length,trace:digest(JSON.stringify(trace)),status:'passed'});
    }
  }
  report.status = 'passed';
} catch (error) {
  report.status = ['ERR_MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED','ENOENT'].includes(error.code) ? 'blocked' : 'failed';
  report.error = error.code ?? 'UNEXPECTED';
  process.exitCode = 1;
}
console.log(JSON.stringify(report));
