import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PROFILES} from '../term/caps.js';
import {examples,manifest,root} from './project.js';
import {ProjectError} from './compiler.js';
import {diagnostics,diagnosticSchema} from './diagnostics.js';
import {schemas} from './schemas.js';

// Only read installed framework files. Selectors are exact lookups and never
// become file paths or module imports. No user compiler or project is needed.
const read = file=>readFileSync(join(root,file),'utf8').replace(/\r\n?/g,'\n');
let paths,widgets;
const modules = ()=>paths ??= JSON.parse(read('src/dev/exports.json'));
const components = ()=>widgets ??= Object.values(JSON.parse(read('src/dev/components.json')))
  .sort((a,b)=>modules()[manifest.name].exports[a.name].spans[0][0]-modules()[manifest.name].exports[b.name].spans[0][0]);
const schemaSet = ()=>({...schemas(),diagnostics:diagnosticSchema()});

const topics = {
  SQLite:['database','table'], Horizon:['surface','responsive'], 'Signal Atlas':['keyboard','state'],
  Logbook:['editor','form'], Checklist:['list','focus'], Office:['documents','editor'],
  Stepdeck:['presentation','navigation'], Catalog:['localization','launch','accessibility'],
  Workbench:['commands','panels'], 'Night Harbor':['animation','reduced-motion'],
  TinyCode:['surface','graphics'], 'Light Table':['layers','graphics','subcells','reduced-motion'],
  'TAF Studio':['developer','editor','graphics','inspection','testing'],
};
function references() {
  return examples.map(({name,path,exportName})=>({
    name,path:existsSync(join(root,path+'x')) ? path+'x' : path,exportName,topics:[...topics[name]],
  }));
}

export function apiIndex() {
  const entries = Object.entries(modules()).map(([specifier,{declaration,exports}])=>{
    const names = category=>Object.keys(exports).filter(name=>exports[name].category===category);
    return {specifier,declaration,values:names('value'),types:names('type')};
  });
  return {
    schema:1,version:manifest.version,modules:entries,
    components:components().map(({name,intrinsic,props})=>({name,intrinsic,props})),
    profiles:structuredClone(PROFILES),examples:references().map(r=>r.path),
    discovery:{selectors:['module','component','schema','diagnostic','example'],
      schemas:Object.keys(schemaSet()),diagnostics:Object.keys(diagnostics()),examples:references().map(r=>r.name)},
  };
}

function missing() {
  throw new ProjectError('TAF_API','Unknown API selection. Use taf api --json for available names.');
}
function selected(object,key) {
  if (key===undefined) return object;
  if (!Object.hasOwn(object,key)) missing();
  return {[key]:object[key]};
}

function describe(module,symbol) {
  const sources = new Map();
  return Object.entries(selected(modules(),module)).map(([specifier,{declaration,exports}])=>{
    const symbols = Object.entries(selected(exports,symbol)).map(([name,{category,kind,spans}])=>{
      const declarations = spans.map(([start,end,line,file=declaration])=>{
        if (!sources.has(file)) sources.set(file,read(file));
        const fragment = sources.get(file).slice(start,end);
        const signature = kind==='variable' ? 'export const '+fragment+';' : fragment;
        return {file,line,signature};
      });
      return {name,category,kind,declarations};
    });
    return {specifier,declaration,symbols};
  });
}

export function apiSpec(query={}) {
  const keys = ['module','symbol','component','schema','diagnostic','example'];
  if (!query || typeof query!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(query)) ||
      Reflect.ownKeys(query).some(k=>!keys.includes(k) || typeof query[k]!=='string' || !query[k])) missing();
  const {module,symbol,component,schema,diagnostic,example} = query;
  const count = [module,component,schema,diagnostic,example].filter(Boolean).length;
  if (count>1 || (symbol && !module)) missing();
  const result = {
    schema:1,version:manifest.version,
    modules:!count || module ? describe(module,symbol) : [],
    components:!count || component ? structuredClone(components().filter(c=>!component ||
      c.name===component || c.intrinsic===component)) : [],
    schemas:!count || schema ? selected(schemaSet(),schema) : {},
    diagnostics:!count || diagnostic ? selected(diagnostics(),diagnostic) : {},
    examples:!count || example ? references().filter(r=>!example || r.name===example) : [],
  };
  if ((component && !result.components.length) || (example && !result.examples.length)) missing();
  return result;
}
