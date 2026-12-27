// Single-use process. The host selects cwd. No shell, package installation,
// custom flags, caller identity or signing material is passed to this worker.
import {constants,getPriority,setPriority} from 'node:os';
import {buildProject, testProject, qualifyProject, ProjectError} from '@lowtolerance/taf/dev';

// Compilers share CPU with the interactive host. Lower only this disposable
// process, never raise an inherited priority or change the host. The queue
// and lifetime limits still apply where the OS declines the scheduling hint.
try {
  const background=constants.priority.PRIORITY_BELOW_NORMAL;
  if (getPriority(0)<background) setPriority(0,background);
} catch {}

async function run({operation,assets,size}) {
  switch (operation) {
    case 'build': return buildProject();
    case 'test': return testProject();
    case 'qualify': return qualifyProject({target:'1.4.0',assets,size});
    default: throw Error();
  }
}

process.once('disconnect',()=>process.exit(1));
process.once('message',async request=>{
  let reply;
  try { reply = {report:await run(request)}; }
  catch (error) {
    if (!(error instanceof ProjectError)) process.exit(1);
    const {code,message,diagnostics,evidence} = error;
    reply = {error:{code,message,diagnostics,evidence}};
  }
  // Project tests already run with a bounded output buffer. Apply a tighter
  // limit to the entire serialized reply before it enters the host process.
  if (Buffer.byteLength(JSON.stringify(reply))>256*1024)
    reply = {error:{code:'TAF_JOB_OUTPUT',message:'Studio report exceeded 256 KiB.'}};
  process.send(reply,error=>process.exit(error ? 1 : 0));
});
