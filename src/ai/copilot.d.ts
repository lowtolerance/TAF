import type {createVision,VisionSession,VisionReview} from './vision.js';
export interface CopilotInput {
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
export function previewFix(source:string,finding:CopilotFinding):string;
export function createCopilot(options:Parameters<typeof createVision>[0]):CopilotSession;
