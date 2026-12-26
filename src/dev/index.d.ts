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
  readonly evidence?:{stage?:QualificationStage;completed?:QualificationStage[];step?:number;diff?:object};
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
export * from './api.js';

export type QualificationStage = 'options'|'manifest'|'build'|'tests'|'ansi'|'web'|'replay'|'package';
export interface QualificationReport {
  schema:1;
  target:Target;
  manifest:AppManifest;
  build:BuildReport;
  checks:QualificationStage[];
  captures:{profile:'ansi'|'web';cols:number;rows:number;wireBytes:number;frameSha256:string;motion:'reduced'|'off'|null}[];
  trace?:{mode:'replay';steps:number;checkpoints:number};
  bundle:ReturnType<typeof packageProject>;
}
/** Runs trusted project tests and profile checks before writing a local archive. */
export function qualifyProject(options?:ProjectOptions & {
  target?:Target;size?:string;keys?:readonly string[];replay?:string;assets?:readonly string[];
}):Promise<QualificationReport>;
