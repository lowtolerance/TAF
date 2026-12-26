import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { apiIndex, buildProject, packageProject, testProject, validateProject, ProjectError } from './index.js';
import { formatInspection } from './inspect.js';
import { sourceEntry } from './project.js';

const text = {type:'string'}, flag = {type:'boolean'}, repeat = {...text,multiple:true};
const commands = {
  api:{}, build:{}, test:{}, validate:{target:text}, check:{target:text},
  package:{target:text,asset:repeat},
  capture:{profile:text,size:text,key:repeat,text:repeat,resize:repeat,click:repeat,
    advance:repeat,plain:flag,inspect:flag,export:text},
};

function pair(value,separator) {
  const parts = value.split(separator);
  if (parts.length!==2 || parts.some(n=>!/^\d{1,3}$/.test(n)))
    throw new ProjectError('TAF_OPTIONS',separator==='x' ? 'Use COLSxROWS, for example 80x25.' : 'Use --click COL,ROW with zero-based coordinates.');
  return parts.map(Number);
}

// Keep app stdout and app-owned timers out of the CLI protocol. A worker is
// disposable, not a sandbox. The in-process testing SDK remains directly usable.
async function capture(entry,flags,tokens) {
  const steps = tokens.filter(t=>t.kind==='option' &&
    ['key','text','resize','click','advance'].includes(t.name)).map(({name,value})=>({
      [name]:name==='resize' ? pair(value,'x') : name==='click' ? pair(value,',')
        : name==='advance' ? Number(value) : value,
    }));
  const [cols,rows] = pair(flags.size ?? '80x25','x');
  const options = {cols,rows,profile:flags.profile ?? (flags.plain?'ansi':'web'),steps,plain:flags.plain,inspect:flags.inspect};
  const app = {entry:sourceEntry(process.cwd(),entry),exportName:flags.export ?? 'default'};
  const worker = new Worker(new URL('./capture-worker.js',import.meta.url),{
    workerData:{app,options},stdout:true,stderr:true,execArgv:[],
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timeout;
  try {
    return await new Promise((resolve,reject)=>{
      timeout = setTimeout(()=>reject(Error('Capture worker timed out. Check startup and input waits.')),15000);
      worker.once('message',resolve);
      worker.once('error',reject);
      worker.once('exit',()=>reject(Error('App exited before producing a capture.')));
    });
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
  }
}

const clean = message => String(message).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'');
export async function projectCommand(command,args) {
  const json = args.includes('--json');
  function report(data,line,ok=true) {
    if (!ok) process.exitCode = 1;
    if (json) console.log(JSON.stringify({schema:1,command,ok,...data}));
    else if (ok) console.log(clean(line));
    else console.error(clean(line));
  }
  try {
    let parsed;
    try {
      parsed = parseArgs({args,options:{...commands[command],json:flag},allowPositionals:true,tokens:true});
    } catch {
      if (args.some(a=>a==='--locale' || a.startsWith('--locale=')))
        throw new ProjectError('TAF_OPTIONS','Use taf locale check to validate translations. Choose a locale with taf dev or taf start.');
      throw new ProjectError('TAF_OPTIONS','Invalid options for taf '+command+'. See taf --help.');
    }
    const {positionals,values:flags,tokens} = parsed;
    const singles = tokens.filter(t=>t.kind==='option' && !commands[command][t.name]?.multiple).map(t=>t.name);
    if (singles.length!==new Set(singles).size || positionals.length>(['validate','check','capture'].includes(command)?1:0))
      throw new ProjectError('TAF_OPTIONS','Unexpected argument or repeated option. See taf --help.');
    const [file] = positionals;
    const target = flags.target ?? '1.3.0';
    switch (command) {
      case 'check': case 'validate': {
        const manifest = validateProject({file,target});
        const {id,version,requires} = manifest;
        return report({target,manifest},'Valid for TAF '+target+'  '+id+'@'+version+'  required services '+(requires.join(', ')||'none'));
      }
      case 'api': {
        const api = apiIndex();
        return report({api},'TAF '+api.version+'\n'+api.modules.map(m=>m.specifier+'  '+m.values.join(' ')).join('\n'));
      }
      case 'build': {
        const build = buildProject();
        return report({build},'Built '+build.files.join(', '));
      }
      case 'package': {
        const bundle = packageProject({target,assets:flags.asset});
        return report({bundle},bundle.file+'  '+bundle.files+' files, '+bundle.size+' bytes\nSHA-256 '+bundle.sha256);
      }
      case 'test': {
        const tests = testProject();
        return report({tests},tests.output.trimEnd(),tests.passed);
      }
      case 'capture': {
        const result = await capture(file,flags,tokens);
        const detail = result.inspector ? '\n'+result.inspector.summary+'\n'+formatInspection(result.inspector) : '';
        return report({capture:result},result.text+detail);
      }
    }
  } catch (error) {
    const code = error instanceof ProjectError ? error.code : 'TAF_'+command.toUpperCase();
    const diagnostics = error.diagnostics ?? [];
    const message = clean(error.message ?? 'Command failed');
    const lines = diagnostics.map(d=>(d.file ? d.file+':'+d.line+':'+d.column+' ' : '')+d.code+' '+d.message);
    report({error:{code,message,diagnostics}},[message,...lines].join('\n'),false);
  }
}
