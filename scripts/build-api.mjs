// Only maintainers need TypeScript. Ship locations into the actual declaration
// files instead of a duplicate copy of their contents in the SDK archive.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,posix,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {componentSchemas} from './component-schemas.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const read = file=>readFileSync(join(root,file),'utf8').replace(/\r\n?/g,'\n');
const manifest = JSON.parse(read('package.json'));
const check = process.argv.includes('--check');
const sorted = (a,b)=>a.name<b.name ? -1 : a.name>b.name ? 1 : 0;

function* declarations() {
  for (const [subpath,target] of Object.entries(manifest.exports)) {
    const file = target.slice(2).replace(/\.js$/,'.d.ts');
    if (!subpath.endsWith('/*')) {
      yield [manifest.name+subpath.slice(1),file];
      continue;
    }
    const dir = posix.dirname(file);
    for (const name of readdirSync(join(root,dir)).sort()) if (name.endsWith('.d.ts'))
      yield [manifest.name+subpath.slice(1,-1)+name.slice(0,-5),dir+'/'+name];
  }
}

function exportsIndex() {
  const entries = [...declarations()];
  const options = {noEmit:true,noLib:true,types:[]};
  const host = ts.createCompilerHost(options);
  const original = host.readFile;
  host.readFile = file=>original(file)?.replace(/\r\n?/g,'\n');
  const program = ts.createProgram(entries.map(([,path])=>join(root,path)),options,host);
  const checker = program.getTypeChecker();
  return Object.fromEntries(entries.map(([specifier,declaration])=>{
    const file = program.getSourceFile(join(root,declaration));
    const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(file)).sort(sorted);
    const exports = {};
    for (const symbol of symbols) {
      if (!symbol.declarations?.some(d=>ts.isExportSpecifier(d) ||
          ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Export)) continue;
      const alias = symbol.flags & ts.SymbolFlags.Alias;
      const target = alias ? checker.getAliasedSymbol(symbol) : symbol;
      const declarations = target.declarations;
      if (!declarations?.length) throw Error('Unresolved export '+specifier+' '+symbol.name);
      const category = target.flags & ts.SymbolFlags.Value ? 'value' : 'type';
      const kind = ts.SyntaxKind[declarations[0].kind].replace('Declaration','').toLowerCase();
      const spans = declarations.map(d=>{
        const source = d.getSourceFile();
        const path = relative(root,source.fileName).split(sep).join('/');
        if (!path.startsWith('src/') || !path.endsWith('.d.ts')) throw Error('External declaration '+path);
        const start = d.getStart(source,true), line = source.getLineAndCharacterOfPosition(d.getStart(source)).line+1;
        return [start,d.end,line,...(path===declaration ? [] : [path])];
      });
      exports[symbol.name] = {category,kind,spans};
    }
    return [specifier,{declaration,exports}];
  }));
}

// One line per export or component keeps regenerated changes reviewable.
function generate(file,records) {
  const lines = Object.entries(records).map(([key,record])=>{
    const prefix = '  '+JSON.stringify(key)+':';
    if (!record.exports) return prefix+JSON.stringify(record);
    const items = Object.entries(record.exports).map(([k,v])=>'    '+JSON.stringify(k)+':'+JSON.stringify(v));
    return prefix+'{"declaration":'+JSON.stringify(record.declaration)+',"exports":{\n'+items.join(',\n')+'\n  }}';
  });
  const bytes = '{\n'+lines.join(',\n')+'\n}\n';
  if (!check) writeFileSync(join(root,file),bytes);
  else if (read(file)!==bytes) throw Error('Outdated '+file+'. Run npm run build:api and review the changes.');
}
generate('src/dev/exports.json',exportsIndex());
generate('src/dev/components.json',componentSchemas(true));
console.log(check ? 'Verified public API and JSX contracts.' : 'Generated public API and JSX contracts.');
