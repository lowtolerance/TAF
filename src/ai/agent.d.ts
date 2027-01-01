import type {AI, Provider} from './index.js';
import type {AIMemory} from './memory.js';
import type {Identity} from '../services/host.js';

export type ToolArguments = Readonly<Record<string,string|number|boolean>>;
export interface ToolRequest {
  readonly name:string;
  readonly description:string;
  readonly effect:'read'|'write';
  readonly args:ToolArguments;
}
export interface ToolContext {
  readonly identity:Identity;
  readonly signal:AbortSignal;
  readonly task:number;
  readonly step:number;
}
export interface AgentTool extends Omit<ToolRequest,'args'> {
  readonly parameters:Readonly<Record<string,'string'|'number'|'boolean'>>;
  readonly validate?:(args:ToolArguments)=>boolean;
  readonly execute:(args:ToolArguments,context:ToolContext)=>string|Promise<string>;
}
export type ApproveTool = (request:ToolRequest,context:ToolContext)=>boolean|Promise<boolean>;
export interface AgentEvent {
  readonly task:number;
  readonly step:number;
  readonly tool?:string;
  readonly event:'requested'|'approved'|'started'|'succeeded'|'denied'|'failed'|'cancelled'|'answered';
}
export interface AgentOptions {
  enabled:true;
  identity:Identity;
  provider:Provider;
  memory?:AIMemory;
  tools?:readonly AgentTool[];
  authorize?:(request:ToolRequest,identity:Identity)=>boolean;
  approve?:ApproveTool;
  onEvent?:(event:AgentEvent)=>void;
  maxSteps?:number;
  timeoutMs?:number;
}
export interface Agent extends AI {
  readonly signal?:AbortSignal;
}
export function createAgent(options?:AgentOptions|{enabled?:false}):Agent;
