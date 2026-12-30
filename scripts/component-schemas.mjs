// Build from the public JSX declarations. TypeScript remains a development
// dependency, and reading the generated catalog never evaluates an app.
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const byName = (a,b)=>a.name<b.name ? -1 : a.name>b.name ? 1 : 0;
const format = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

function literals(type,checker) {
  const values = [];
  for (const member of type.isUnion() ? type.types : [type]) {
    if (member.isStringLiteral() || member.isNumberLiteral()) values.push(member.value);
    else if (member.flags & ts.TypeFlags.Null) values.push(null);
    else if (member.flags & ts.TypeFlags.BooleanLiteral) values.push(checker.typeToString(member)==='true');
    else return; // A partial list would exclude legal inputs.
  }
  return values;
}

function propertySchema(symbol,checker,source) {
  // Resolve inherited fields, Omit/Pick and generic callbacks at the concrete
  // intrinsic. Keep the short alias as well as its resolved call signatures.
  const value = checker.getTypeOfSymbolAtLocation(symbol,source);
  const type = checker.typeToString(value,source,format);
  const result = {type,required:!(symbol.flags & ts.SymbolFlags.Optional)};
  const values = type==='boolean' ? undefined : literals(value,checker);
  if (values) result.values = values;
  const calls = value.getCallSignatures();
  if (calls.length) result.signatures = calls.map(call=>checker.signatureToString(call,source,format));
  const description = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim();
  if (description) result.description = description.replace(/\s+/g,' ');
  if (symbol.name==='responsive') {
    const overrides = value.getStringIndexType();
    if (!overrides) throw Error('Expected a responsive breakpoint map');
    result.overrideKeys = overrides.getProperties().map(p=>p.name).sort();
  }
  return result;
}

export function componentSchemas(includeComposites=false) {
  const file = fileURLToPath(new URL('../src/index.d.ts',import.meta.url));
  // Match the UI-only consumer. exactOptionalPropertyTypes keeps optionality
  // separate from the value type, including children?: never on leaf widgets.
  const program = ts.createProgram([file],{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,
    lib:['lib.es2022.d.ts'],types:[],strict:true,exactOptionalPropertyTypes:true,
  });
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(file);
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(entry));
  const jsx = exports.find(s=>s.name==='JSX');
  const table = checker.getExportsOfModule(jsx).find(s=>s.name==='IntrinsicElements');
  const tags = checker.getDeclaredTypeOfSymbol(table).getProperties().toSorted(byName);
  const aliases = new Map();
  for (const symbol of exports) {
    const type = checker.getTypeOfSymbolAtLocation(symbol,entry);
    if (!type.isStringLiteral()) continue;
    if (aliases.has(type.value)) throw Error('Duplicate component alias for '+type.value);
    aliases.set(type.value,symbol.name);
  }
  const records = Object.fromEntries(tags.map(tag=>{
    const intrinsic = tag.name, name = aliases.get(intrinsic);
    if (!name) throw Error('Missing component alias for '+intrinsic);
    const source = tag.valueDeclaration.getSourceFile();
    const props = checker.getTypeOfSymbolAtLocation(tag,source);
    const properties = Object.fromEntries(props.getProperties().toSorted(byName)
      .map(prop=>[prop.name,propertySchema(prop,checker,source)]));
    return [intrinsic,{name,intrinsic,props:tag.valueDeclaration.type.getText(),properties}];
  }));
  // Function components have JSX props but no lowercase intrinsic alias.
  if (includeComposites) for (const name of ['ScrollView','RichText','CommandBar','Dialog','TreeView','SplitPane','DataGrid','AppShell','Chart','Sparkline','Meter','Waveform','MessageFeed','PresenceList','NotificationCenter','SpectatorView','GameViewport','GameHUD','DialogueBox','Cutscene']) {
    const props = name+'Props';
    const symbol = exports.find(s=>s.name===props);
    const source = symbol.declarations[0].getSourceFile();
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const properties = Object.fromEntries(type.getProperties().toSorted(byName)
      .map(prop=>[prop.name,propertySchema(prop,checker,source)]));
    records[name]={name,intrinsic:null,props,properties};
  }
  return records;
}
