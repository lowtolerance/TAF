import { parseArgs } from 'node:util';
import { apiIndex, apiSpec, qualifyProject, buildProject, packageProject, testProject, validateProject, ProjectError } from './index.js';
import { formatInspection } from './inspect.js';
import { formatDebug } from './debug.js';
import { capture } from './capture.js';
import { repairHint } from './diagnostics.js';

const text = {type:'string'}, flag = {type:'boolean'}, repeat = {...text,multiple:true};
const commands = {
  runtime:{profile:text,feature:repeat,app:repeat,verify:flag},
  api:{module:text,symbol:text,component:text,schema:text,example:text,diagnostic:text,all:flag},
  qualify:{target:text,size:text,key:repeat,replay:text,asset:repeat},
  build:{web:flag,standalone:flag,'min-cols':text}, test:{}, validate:{target:text}, check:{target:text},
  package:{target:text,asset:repeat},
  capture:{profile:text,size:text,key:repeat,text:repeat,resize:repeat,click:repeat,
    advance:repeat,tap:repeat,plain:flag,inspect:flag,debug:flag,export:text,
    record:text,replay:text,seed:text,'reduced-motion':flag},
};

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
    if (singles.length!==new Set(singles).size || positionals.length>(['validate','check','capture','runtime'].includes(command)?1:0))
      throw new ProjectError('TAF_OPTIONS','Unexpected argument or repeated option. See taf --help.');
    const [file] = positionals;
    const target = flags.target ?? '1.3.0';
    switch (command) {
      case 'check': case 'validate': {
        const manifest = validateProject({file,target});
        const {id,version,requires} = manifest;
        return report({target,manifest},'Valid for TAF '+target+'  '+id+'@'+version+'  required services '+(requires.join(', ')||'none'));
      }
      case 'runtime': {
        const {buildRuntimePackage,verifyRuntimePackage} = await import('./runtime-package.js');
        const build = flags.verify ? verifyRuntimePackage : buildRuntimePackage;
        const runtime = build({directory:file,profile:flags.profile,features:flags.feature,apps:flags.app});
        return report({runtime},(flags.verify?'Verified ':'Built ')+runtime.profile+' runtime in '+runtime.directory+
          ' ('+runtime.files+' files, '+runtime.bytes+' bytes)\nSHA-256 '+runtime.sha256);
      }
      case 'api': {
        const {json:machine,all,...query} = flags;
        if (all && Object.keys(query).length)
          throw new ProjectError('TAF_OPTIONS','Use --all by itself or select one API.');
        if (all || Object.keys(query).length) {
          const spec = apiSpec(query);
          return report({spec},machine ? '' : JSON.stringify(spec,null,2));
        }
        const api = apiIndex();
        return report({api},'TAF '+api.version+'\n'+api.modules.map(m=>m.specifier+'  '+m.values.join(' ')).join('\n'));
      }
      case 'build': {
        const columns = flags['min-cols'];
        if (columns !== undefined && (!flags.web || !/^\d{1,3}$/.test(columns)))
          throw new ProjectError('TAF_OPTIONS','Use --min-cols with --web and a whole number, such as --min-cols 56.');
        if (flags.standalone) {
          if (flags.web) throw new ProjectError('TAF_OPTIONS','Choose either --standalone or --web.');
          const {buildTerminal} = await import('./terminal-build.js');
          const terminal = await buildTerminal();
          return report({terminal},'Built '+terminal.file+' ('+terminal.bytes+' bytes)');
        }
        if (flags.web) {
          const {buildPage} = await import('./web-build.js');
          const {build,web} = await buildPage({minCols:columns && Number(columns)});
          const notes = web.unavailable.length ? '\nUnavailable in a page if called: '+web.unavailable.join(', ') : '';
          return report({build,web},'Built '+web.file+'  '+Math.ceil(web.bytes/1024)+' KB, '+(web.audio ? 'with' : 'without')+' the audio engine'+notes);
        }
        const build = buildProject();
        return report({build},'Built '+build.files.join(', '));
      }
      case 'qualify': {
        const qualification = await qualifyProject({target,size:flags.size,keys:flags.key,replay:flags.replay,assets:flags.asset});
        const {checks,bundle} = qualification;
        return report({qualification},'Passed '+checks.join(', ')+'\n'+bundle.file+'  SHA-256 '+bundle.sha256);
      }
      case 'package': {
        const bundle = packageProject({target,assets:flags.asset});
        return report({bundle},bundle.file+'  '+bundle.files+' files, '+bundle.size+' bytes\nSHA-256 '+bundle.sha256);
      }
      case 'test': {
        const tests = testProject();
        if (tests.passed) return report({tests},tests.output.trimEnd());
        const code = 'TAF_TESTS';
        const error = {code,message:'Project tests failed.',diagnostics:[],hint:repairHint(code)};
        return report({tests,error},tests.output.trimEnd()+'\n'+error.hint,false);
      }
      case 'capture': {
        const data = await capture(file,flags,tokens);
        const {capture:result,trace} = data;
        const detail = result.inspector ? '\n'+result.inspector.summary+'\n'+formatInspection(result.inspector) : '';
        const status = trace ? '\n'+(trace.mode==='record'?'Recorded':'Verified')+' '+trace.checkpoints+' checkpoints.' : '';
        const debug = !json && result.debug ? '\n'+formatDebug(result.debug) : '';
        return report(data,result.text+detail+status+debug);
      }
    }
  } catch (error) {
    const code = error instanceof ProjectError ? error.code : 'TAF_'+command.toUpperCase();
    const diagnostics = error.diagnostics ?? [];
    const message = clean(error.message ?? 'Command failed');
    const lines = diagnostics.map(d=>(d.file ? d.file+':'+d.line+':'+d.column+' ' : '')+d.code+' '+d.message);
    if (!json && error instanceof ProjectError && error.evidence?.debug)
      lines.push(formatDebug(error.evidence.debug));
    if (error.evidence?.stage) lines.unshift('Stopped during '+error.evidence.stage+'.');
    const hint = repairHint(code);
    if (hint) lines.push(hint);
    report({error:{code,message,diagnostics,hint,...(error instanceof ProjectError && error.evidence)}},[message,...lines].join('\n'),false);
  }
}
