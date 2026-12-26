export * from './debug.js';
import type { AppManifest } from '../services/manifest.js';

export type ProjectOptions = {directory?:string};
export type Target = '1.3.0' | '1.4.0';
export interface BuildReport {entry:string; files:string[]}
export interface Diagnostic {code:string; message:string; file?:string; line?:number; column?:number}
export class ProjectError extends Error {
  constructor(code:string,message:string,diagnostics?:Diagnostic[]);
  readonly code:string;
  readonly diagnostics:Diagnostic[];
}
export function scaffold(folder:string,template?:'basic'|'reader'|'horizon'|'jsx'|'tsx'):string;
export function validateProject(options?:ProjectOptions & {file?:string; target?:Target}):AppManifest;
export function buildProject(options?:ProjectOptions):BuildReport;
export function testProject(options?:ProjectOptions):{build:BuildReport; passed:boolean; output:string};
export function packageProject(options?:ProjectOptions & {target?:Target; assets?:readonly string[]}):{
  file:string; sha256:string; files:number; size:number;
};
export function previewProject(options?:ProjectOptions & {
  entry?:string; exportName?:string; size?:string; port?:number; watch?:boolean;
  /** Stage incremental builds on loopback and resume explicitly versioned views. */
  hot?:boolean; debug?:boolean;
  inspect?:boolean; reader?:boolean; locale?:string;
}):Promise<{url:string; close():Promise<void>}>;
export function apiIndex():{
  schema:1; version:string;
  modules:{specifier:string; declaration:string; values:string[]; types:string[]}[];
  components:{name:string; intrinsic:string; props:string}[];
  profiles:typeof import('../term/caps.js').PROFILES;
  examples:string[];
};
