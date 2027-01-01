import type {createVision,VisionSession,VisionReview} from './vision.js';
/** Obtain this opaque target from a resolver. A JSON copy cannot authorize suggestions. */
export type CopilotSDK = {readonly status:'unknown'} | {
  readonly status:'verified';
  readonly profile:'sdk'|'core'|'ui'|'web'|'full';
  readonly runtimeSha256:string;
  readonly catalogSha256:string;
};
/** Verify an installed TAF package without executing it. */
export function resolveCopilotSDK(directory:string):CopilotSDK;
/** Verify the project's direct node_modules/@lowtolerance/taf installation. */
export function resolveProjectSDK(directory:string):CopilotSDK;
export interface CopilotInput {
  /** Omit for a standalone snippet against the developer SDK. */
  sdk?:CopilotSDK;
  source?:string;
  diagnostic?:string;
  question?:string;
  capture?:unknown;
}
export interface CopilotFinding {
  title:string;
  detail:string;
  line?:number;
  fix?:{before:string;after:string};
}
export interface CopilotSession extends Omit<VisionSession,'inspect'> {
  inspect(input?:CopilotInput,range?:{first:number;last:number}):{
    findings:CopilotFinding[];
    review:VisionReview;
  };
}
export function analyzeProject(input?:CopilotInput):CopilotFinding[];
export function previewFix(source:string,finding:CopilotFinding,sdk?:CopilotSDK):string;
export function createCopilot(options:Parameters<typeof createVision>[0]):CopilotSession;
