import { createRequire } from 'node:module';
import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

export class ProjectError extends Error {
  constructor(code, message, diagnostics = []) {
    super(message);
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

const portable = name => name.split(sep).join('/');

// Use the project's locked TypeScript. TypeScript must never choose where to
// write on disk. Capture this invocation's emit, including on a dirty checkout.
export function compile(directory) {
  const config = join(directory,'tsconfig.json');
  if (!existsSync(config))
    throw new ProjectError('TAF_CONFIG','Missing tsconfig.json. Start with taf create my-app --template jsx or tsx.');
  let ts;
  try { ts = createRequire(config)('typescript'); }
  catch { throw new ProjectError('TAF_COMPILER','Install the project compiler with npm ci or npm install -D typescript.'); }

  function check(errors) {
    if (!errors.length) return;
    const diagnostics = errors.slice(0,100).map(d => {
      const item = {code:'TS'+d.code, message:ts.flattenDiagnosticMessageText(d.messageText,'\n')};
      if (d.file && d.start != null) {
        const pos = d.file.getLineAndCharacterOfPosition(d.start);
        const path = portable(relative(directory,d.file.fileName));
        Object.assign(item,{file:path.startsWith('../') ? '<external>' : path,line:pos.line+1,column:pos.character+1});
      }
      return item;
    });
    throw new ProjectError('TAF_COMPILE','Fix the TypeScript diagnostics and rebuild.',diagnostics);
  }
  const {config:json,error} = ts.readConfigFile(config,ts.sys.readFile);
  if (error) check([error]);
  const parsed = ts.parseJsonConfigFileContent(json,ts.sys,directory,undefined,config);
  check(parsed.errors);
  const options = {...parsed.options, noEmitOnError:true, newLine:ts.NewLineKind.LineFeed};
  if (options.module !== ts.ModuleKind.NodeNext || !options.outDir || resolve(options.outDir) !== join(directory,'dist') || options.noEmit ||
      parsed.projectReferences?.length || options.emitDeclarationOnly || options.incremental || options.composite || options.outFile)
    throw new ProjectError('TAF_CONFIG','Use module "NodeNext", outDir "dist" and a single emitting project without incremental or composite output.');
  const program = ts.createProgram(parsed.fileNames,options);
  const sources = program.getSourceFiles().filter(s=>!s.isDeclarationFile && !program.isSourceFileFromExternalLibrary(s));
  if (sources.some(s=>s.impliedNodeFormat !== ts.ModuleKind.ESNext))
    throw new ProjectError('TAF_CONFIG','Use ESM sources. Set "type" to "module" in package.json and check nested package scopes.');
  const root = realpathSync(directory);
  for (const source of sources) {
    const path = source.fileName;
    const local = relative(directory,path);
    if (!local.startsWith('src'+sep) || relative(root,realpathSync(path)) !== local)
      throw new ProjectError('TAF_SOURCE','Compile regular source files inside src/. Remove links and external sources.');
    const stem = path.replace(/\.[jt]sx?$/,'');
    if (['.js','.jsx','.ts','.tsx'].filter(suffix=>existsSync(stem+suffix)).length>1)
      throw new ProjectError('TAF_SOURCE','Ambiguous sources for '+portable(local)+'. Keep just one extension and move compiled output to dist/.');
  }
  const files = new Map();
  const result = program.emit(undefined,(filename,source)=>{
    const path = portable(relative(directory,filename));
    if (!/^dist\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(path) || files.has(path))
      throw new ProjectError('TAF_OUTPUT','Emit only JavaScript under dist/. Disable maps and declarations and check output names.');
    files.set(path,source);
  });
  check(result.diagnostics);
  if (result.emitSkipped || !files.has('dist/app.js'))
    throw new ProjectError('TAF_ENTRY','Expected dist/app.js. Include src/app.jsx or src/app.tsx and set rootDir to src.');
  const app = sources.find(s=>/^src\/app\.[jt]sx?$/.test(portable(relative(directory,s.fileName))));
  const checker = program.getTypeChecker();
  const symbol = app && checker.getSymbolAtLocation(app);
  const entry = symbol && checker.getExportsOfModule(symbol).find(s=>s.name==='default');
  if (!entry || !checker.getTypeOfSymbolAtLocation(entry,app).getCallSignatures().length)
    throw new ProjectError('TAF_ENTRY','Export an application function as default from src/app.');
  return files;
}

export function buildProject({directory = process.cwd()} = {}) {
  directory = resolve(directory);
  const files = compile(directory);
  // No recursive removal of a user's dist. Replace each current JS file by
  // rename. Refuse links in intermediate directories and at existing outputs.
  for (const name of files.keys()) {
    let parent = directory;
    for (const part of name.split('/').slice(0,-1)) {
      parent = join(parent,part);
      const info = lstatSync(parent,{throwIfNoEntry:false});
      if (!info) mkdirSync(parent);
      else if (!info.isDirectory()) throw new ProjectError('TAF_OUTPUT','Use ordinary directories under dist/.');
    }
    const info = lstatSync(join(directory,name),{throwIfNoEntry:false});
    if (info && !info.isFile()) throw new ProjectError('TAF_OUTPUT','Remove linked or non-file outputs under dist/.');
  }
  for (const [name,source] of files) {
    const output = join(directory,name);
    const tmp = join(dirname(output),'.taf-'+randomUUID());
    try {
      writeFileSync(tmp,source,{flag:'wx'});
      renameSync(tmp,output);
    } finally { rmSync(tmp,{force:true}); }
  }
  return {entry:'dist/app.js',files:[...files.keys()].sort()};
}
