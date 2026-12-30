import type {Identity} from '../services/host.js';
import type {Agent} from './agent.js';

export interface WorkContext {
  readonly identity:Identity;
  readonly signal:AbortSignal;
  readonly job:number;
  readonly step:string;
  readonly run:number;
  readonly input:string;
  readonly results:Readonly<Record<string,string>>;
}
export interface WorkerBinding {
  id:string;
  run:(context:WorkContext)=>string|Promise<string>;
  agent?:Agent;
  instructions?:string;
}
export interface WorkStep {
  id:string;
  worker:string;
  needs?:readonly string[];
}
export interface WorkPlan {
  input:string;
  steps:readonly WorkStep[];
  delayMs?:number;
  at?:number;
  repeat?:{everyMs:number; count:number};
  signal?:AbortSignal;
}
export type JobStatus = 'scheduled'|'queued'|'running'|'succeeded'|'failed'|'timed-out'|'cancelled';
export interface StepSnapshot {
  readonly id:string;
  readonly worker:string;
  readonly status:Exclude<JobStatus,'scheduled'|'queued'>|'waiting';
  readonly mode?:'local'|'agent';
  readonly output?:string;
}
export interface JobSnapshot {
  readonly id:number;
  readonly status:JobStatus;
  readonly run:number;
  readonly dueAt:number;
  readonly steps:readonly StepSnapshot[];
}
export interface BackgroundJob {
  readonly id:number;
  readonly done:Promise<JobSnapshot>;
  snapshot():JobSnapshot;
  cancel():void;
}
export interface WorkEvent {
  readonly job:number;
  readonly run:number;
  readonly status:JobStatus;
  readonly step?:string;
}
export interface OrchestratorOptions {
  identity:Identity;
  workers:readonly WorkerBinding[];
  enabled?:boolean;
  grant?:AbortSignal;
  concurrency?:number;
  maxJobs?:number;
  timeoutMs?:number;
  onEvent?:(event:WorkEvent)=>void;
}
export interface Orchestrator {
  readonly signal:AbortSignal;
  submit(plan:WorkPlan):BackgroundJob;
  dispose():void;
}
export function createOrchestrator(options:OrchestratorOptions):Orchestrator;
