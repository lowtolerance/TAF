// Disposable development host for explicitly trusted operators and developers.
// These grants restrict UI operations, not what Node code can do on the machine.
import {createHash} from 'node:crypto';
import {addAbortListener} from 'node:events';
import {cpSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isPromise} from 'node:util/types';
import {
  captureProject,openPreviewSession,openProjectSources,ProjectError,scaffold,validateProject,
} from '@lowtolerance/taf/dev';
import {scopeApplication} from '@lowtolerance/taf/runtime';
import {hostedStudio} from './app.js';
import {createStudioJobs} from './jobs.js';
import {createStudioPreviews} from './previews.js';
import {createStudioReview} from './review.js';

const assets=['assets/help.md'];
const target='1.4.0';
const entry='src/app.tsx';
const editable=[entry,'src/cues.ts','src/check.mjs',...assets,'taf.json'];
const denied=()=>new ProjectError('TAF_STUDIO_DENIED','Studio project unavailable.');
const stale=()=>new ProjectError('TAF_STUDIO_STALE','Press K to qualify the current project before submitting.');
const remove=dir=>rmSync(dir,{force:true,recursive:true,maxRetries:5});

// Provision dependencies exactly once, before accepting sessions. Callers get
// separate writable projects below this SDK, never an install command or path.
function createWorkspace(starter,app) {
  const directory=mkdtempSync(join(starter,'workspace-'));
  try {
    for (const file of ['src','tsconfig.json']) cpSync(join(starter,file),join(directory,file),{recursive:true});
    const descriptor=JSON.parse(readFileSync(join(starter,'taf.json'),'utf8'));
    writeFileSync(join(directory,'taf.json'),JSON.stringify({...descriptor,id:app},null,2)+'\n');
    writeFileSync(join(directory,'package.json'),'{"private":true,"type":"module"}\n');
    mkdirSync(join(directory,'assets'));
    writeFileSync(join(directory,assets[0]),'# Set List\n\nEnter advances. Tab moves focus.\n');
    const sources=openProjectSources({directory,writable:true,assets});
    return {directory,sources};
  } catch (error) {
    remove(directory);
    throw error;
  }
}

// Qualify creates a versioned archive in the disposable workspace. Move the
// tested bytes into a private, single-use slot so a later edit can requalify
// the same draft version. Never reread an applicant-supplied path on submit.
function takeBundle(file,bundle) {
  const info=lstatSync(file);
  if (!info.isFile() || info.nlink!==1 || info.size!==bundle.size || info.size>1024*1024) throw stale();
  const bytes=readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex')!==bundle.sha256) throw stale();
  return bytes;
}

function openWorkspace(binding,jobs,previews,authorize,signal) {
  const {directory,sources}=binding.workspace;
  const {scope,review}=binding;
  const stop=new AbortController();
  const lifetime=AbortSignal.any([signal,stop.signal]);
  let qualified, busy, ending;
  function invalidate() {
    qualified?.valid.abort(stale());
    qualified=undefined;
  }
  function check(action,cancel=lifetime) {
    cancel.throwIfAborted();
    if (!authorize(scope,action)) throw denied();
    cancel.throwIfAborted();
  }
  function revision() {
    return [...editable,'package.json','tsconfig.json'].map(name=>sources.read(name).revision).join('.');
  }
  function available() {
    if (busy) throw new ProjectError('TAF_JOB_BUSY','Finish the current Studio operation first.');
  }
  function manifest() {
    sources.read('taf.json');
    const m=validateProject({directory,target});
    if (m.id!==scope.app || m.entry!=='set-list' || m.requires.length || m.optional.length ||
        Object.keys(m.dependencies).length) throw denied();
    return m;
  }
  // Count a live session until its worker exits. A disconnect during startup
  // must also retire the worker before this workspace may be reopened.
  async function run(action,signal,operation) {
    const cancel=signal ? AbortSignal.any([lifetime,signal]) : lifetime;
    check(action,cancel);
    available();
    const done=Promise.withResolvers();
    busy=done.promise;
    function finish() { busy=undefined; done.resolve(); }
    let live;
    try {
      const result=action==='live' || action==='capture'
        ? await previews.run(scope,action,cancel,()=>check(action,cancel),operation)
        : await operation(cancel);
      if (action==='live') {
        live=result;
        live.finished.then(finish,finish);
      }
      check(action,cancel);
      return result;
    } catch (error) {
      if (action==='qualify') invalidate();
      await live?.close();
      throw error;
    } finally { if (!live) finish(); }
  }
  function job(action,{cols,rows,signal}={}) {
    return run(action,signal,async cancel=>{
      const before=revision();
      const m=manifest();
      const name='taf-'+m.id+'-'+m.version+'.tgz';
      const archive=join(directory,name);
      let report,bytes;
      try {
        report=await jobs.run(scope,action,{directory,cols,rows,assets,signal:cancel,
          checkGrant:()=>check(action,cancel)});
        if (action==='qualify') {
          if (report.bundle.file!==name) throw stale();
          bytes=takeBundle(archive,report.bundle);
        }
      } finally {
        // Even a cancelled job may have completed the SDK's atomic write.
        // Only clean this host's derived draft path after the child exits.
        if (action==='qualify') {
          const stat=lstatSync(archive,{throwIfNoEntry:false});
          if (stat?.isFile() && stat.nlink===1) unlinkSync(archive);
        }
      }
      check(action,cancel);
      if (before!==revision()) throw stale();
      if (action==='build') return report.files;
      if (action==='test') {
        if (!report.passed) throw Object.assign(new ProjectError('TAF_TESTS','Project tests failed.'),{output:report.output});
        return report.output.trim().split(/\r?\n/);
      }
      if (report.manifest.id!==scope.app || report.manifest.version!==m.version) throw stale();
      qualified={report,bytes,before,valid:new AbortController()};
      return [report.checks.join(' > '),...report.captures.map(c=>c.profile+'  '+c.cols+'x'+c.rows),
        report.bundle.file,report.bundle.size+' bytes',report.bundle.sha256,'S submits for review.'];
    });
  }
  const project=Object.freeze({
    name:scope.app,mode:'Trusted host',files:Object.freeze([...editable]),
    read(name) {
      check('read');
      if (!editable.includes(name)) throw denied();
      return sources.read(name);
    },
    save(name,change) {
      check('save');
      available();
      if (!editable.includes(name)) throw denied();
      const saved=sources.save(name,change);
      invalidate();
      return saved;
    },
    validate({signal}={}) {
      check('validate');
      signal?.throwIfAborted();
      const m=manifest();
      return [m.id+'  '+m.version,'Target TAF '+target,'Entry '+m.entry,'Asset '+assets[0]];
    },
    build:options=>job('build',options),
    test:options=>job('test',options),
    qualify(options) {
      invalidate();
      return job('qualify',options);
    },
    async submit({signal}={}) {
      lifetime.throwIfAborted();
      signal?.throwIfAborted();
      available();
      if (!qualified || revision()!==qualified.before) throw stale();
      // The operator's digest check may synchronously withdraw this lease.
      // Keep edits and recursive submissions out until staging has finished.
      const cancel=AbortSignal.any([lifetime,qualified.valid.signal,...(signal ? [signal] : [])]);
      busy=Promise.resolve();
      try {
        const {id,version,sha256}=review.submit(qualified.report,qualified.bytes,cancel);
        invalidate();
        return [id+'  '+version,sha256,'Awaiting independent review.'];
      } finally { busy=undefined; }
    },
    capture({profile,cols,rows,mouse,plain,steps,reducedMotion,seed,debug,inspect,signal}) {
      return run('capture',signal,cancel=>{
        revision();
        return captureProject({directory,entry,profile,cols,rows,mouse,plain,steps,reducedMotion,seed,debug,inspect,
          hosted:true,signal:cancel});
      });
    },
    live({cols,rows,clock,onFrame,display,reducedMotion,debug,inspect,signal}) {
      return run('live',signal,(cancel,guard)=>{
        revision();
        return openPreviewSession({directory,entry,cols,rows,clock,display,reducedMotion,debug,inspect,hosted:true,signal:cancel,
          onFrame(frame) { guard(); return onFrame(frame); }});
      });
    },
  });
  function close() {
    if (!ending) {
      ending=Promise.resolve(busy).then(()=>{binding.active=undefined;});
      listener[Symbol.dispose]();
      stop.abort();
      invalidate();
    }
    return ending;
  }
  const listener=addAbortListener(signal,close);
  return Object.freeze({project,close});
}

// Host-only interface. Bind authenticated identities before launching the
// Studio app. Never expose the factory, open(), or reviewer object to callers.
export function createStudioHost(options={}) {
  return createHost(options);
}

// A single disposable author fixture. Neither signing keys nor a review
// store exist in this process. Matching an expected digest is diagnostic
// only. The operator independently builds an approved source snapshot.
export function createStudioAuthor({project,authorize,prepare,expected}) {
  if (typeof prepare!=='function' || typeof expected!=='string' || !/^[a-f0-9]{64}$/.test(expected))
    throw denied();
  return createHost({projects:[project],authorize},{prepare,expected});
}

function createHost({projects,authorize,limits},author) {
  if (!Array.isArray(projects) || !projects.length || projects.length>8 || typeof authorize!=='function')
    throw denied();
  const bindings=[],views=new Set();
  const shutdown=new AbortController();
  const jobs=createStudioJobs(limits);
  const previews=createStudioPreviews(limits);
  const root=mkdtempSync(join(realpathSync(tmpdir()),'taf-studio-'));
  let starter,closing;
  const allowed=(scope,action)=>{
    if (closing) return false;
    try {
      const result=authorize(Object.freeze({...scope,action}));
      if (isPromise(result)) result.catch(()=>{});
      return result===true && !closing;
    } catch { return false; }
  };
  try {
    for (const {tenant,user,app,reviewer,trusted} of projects) {
      const scope=Object.freeze({tenant,user,app});
      if (trusted!==true || !allowed(scope,'provision') ||
          bindings.some(b=>b.scope.tenant===tenant && (b.scope.user===user || b.scope.app===app))) throw denied();
      const review=author ? {
        submit(report,bytes,signal) {
          const sha256=createHash('sha256').update(bytes).digest('hex');
          if (sha256!==author.expected || !allowed({...scope,sha256},'submit')) throw denied();
          signal.throwIfAborted();
          return {id:app,version:report.manifest.version,sha256};
        },
        close() {},
      } : createStudioReview({...scope,reviewer,authorize:q=>allowed(q,q.action)});
      bindings.push({scope,review});
    }
    starter=author ? author.prepare(join(root,'starter')) : scaffold(join(root,'starter'),'tsx',{offline:true});
  } catch (error) {
    for (const {review} of bindings) review.close();
    remove(root);
    throw error;
  }
  function lookup({tenant,user,app}) {
    const found=bindings.find(({scope:s})=>s.tenant===tenant && s.user===user && s.app===app);
    if (closing || !found) throw denied();
    return found;
  }
  function open(caller) {
    const binding=lookup(caller);
    const {signal}=caller;
    if (!(signal instanceof AbortSignal) || signal.aborted || binding.active || !allowed(binding.scope,'open') ||
        signal.aborted || binding.active)
      throw denied();
    binding.workspace ??= createWorkspace(starter,binding.scope.app);
    return binding.active=openWorkspace(binding,jobs,previews,allowed,signal);
  }
  return Object.freeze({
    open,
    studio({tenant,user,app,signal}) {
      const lifetime=AbortSignal.any([shutdown.signal,signal]);
      return scopeApplication(async ui=>{
        const lease=open({tenant,user,app,signal:ui.signal});
        const done=Promise.withResolvers();
        views.add(done.promise);
        try { return await hostedStudio(lease.project)(ui); }
        finally {
          await lease.close();
          views.delete(done.promise);
          done.resolve();
        }
      },lifetime);
    },
    review(owner) {
      if (author) throw denied();
      const {list,submissions,plan,approve,launch}=lookup(owner).review;
      return Object.freeze({list,submissions,plan,approve,launch});
    },
    stats:jobs.stats,
    previewStats:previews.stats,
    close() {
      if (closing) return closing;
      const done=Promise.withResolvers();
      closing=done.promise;
      shutdown.abort();
      done.resolve(Promise.all([jobs.close(),previews.close(),...views,
        ...bindings.flatMap(b=>[b.active?.close(),b.review.close()])]).then(()=>remove(root)));
      return closing;
    },
  });
}
