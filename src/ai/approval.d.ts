import type {ViewNode} from '@lowtolerance/taf/ui';
import type {AI} from './index.js';
import type {ToolRequest} from './agent.js';

declare const channel:unique symbol;
export interface ApprovalChannel {
  readonly [channel]:true;
  approve(request:ToolRequest,options:{signal:AbortSignal}):Promise<boolean>;
}
export function createApprovalChannel():ApprovalChannel;
export function AgentAssistant(props:{ai:AI;approvals:ApprovalChannel}):ViewNode;
