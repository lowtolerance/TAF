export * from './debug.js';
export * from './sources.js';
import type { AppManifest } from '../services/manifest.js';
import type { AppCapture, CaptureOptions } from '../testing/index.js';
import type { DebugReport } from './debug.js';

export type ProjectOptions = {directory?:string};
export type Target = '1.3.0' | '1.4.0' | '1.5.0';
export interface BuildReport {entry:string; files:string[]}
export interface Diagnostic {code:string; message:string; file?:string; line?:number; column?:number}
export class ProjectError extends Error {
  constructor(code:string,message:string,diagnostics?:Diagnostic[]);
  readonly code:string;
  readonly diagnostics:Diagnostic[];
  readonly evidence?:{stage?:QualificationStage;completed?:QualificationStage[];step?:number;diff?:object;debug?:DebugReport};
}
export function scaffold(folder:string,template?:'basic'|'minimal'|'ui'|'reader'|'horizon'|'jsx'|'tsx',options?:{offline?:boolean}):string;
export function validateProject(options?:ProjectOptions & {file?:string; target?:Target}):AppManifest;
export function buildProject(options?:ProjectOptions):BuildReport;
/** Bundle src/app, TAF and any audio engine into one page, using the project's own esbuild. */
export function buildPage(options?:ProjectOptions & {
  /** Columns to keep on a small screen, 20 to 240. Defaults to 40. */
  minCols?:number}):Promise<{build:BuildReport; web:{
  file:string; bytes:number; audio:boolean;
  /** Node modules that a package may ask for later. Each call throws in a page. */
  unavailable:string[];
}}>;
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

export type ProjectCaptureOptions = ProjectOptions & Pick<CaptureOptions,
  'profile'|'cols'|'rows'|'mouse'|'plain'|'reducedMotion'|'seed'|'steps'|'inspect'|'debug'
> & {
  entry?:string;
  exportName?:string;
  /** Filter the worker environment and request V8 heap limits for trusted
   * hosted projects. The process working directory and OS privileges are shared. */
  hosted?:boolean;
  signal?:typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
};
/** Run a trusted project entry in a fresh, disposable worker. Defaults to web
 * (ANSI for plain output). A worker does not restrict host privileges. */
export function captureProject(options?:ProjectCaptureOptions):Promise<Omit<AppCapture<never>,'result'>>;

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

export * from './embedded.js';
export * from './runtime-package.js';
/** Bundle a JavaScript terminal entry and the TAF code it uses into one Node ESM file. */
export function buildTerminal(options?:ProjectOptions):Promise<{file:string;bytes:number}>;
