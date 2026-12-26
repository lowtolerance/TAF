import type {IntentOptions} from '../intents/index.js';
import type {PackageBinding,PackageReport} from '../packages/store.js';
import type {RegistryOptions} from '../registry/index.js';
import type {Application} from '../runtime/index.js';
import type {Settings} from '../services/settings.js';
import type {GuardedService,ResourceOptions} from './resources.js';

export {signSnapshot,verifySnapshot} from './publishers.js';
export type {PublisherTrust,PublisherProof,SnapshotSignature} from './publishers.js';
export {openPermissionAudit} from './audit.js';
export type {PermissionAudit,AuditEntry,AuditEvent} from './audit.js';
export type {ResourceLimits,ResourceScope,ResourceOperation,GuardedService,ResourceOptions} from './resources.js';

export interface CallerIdentity {
  readonly tenant:string;
  readonly user:string;
  readonly signal?:AbortSignal;
}
export type Authorization = Readonly<{
  tenant:string;
  user:string;
  app:string;
  version:string;
  sha256:string;
  publisher:string;
} & ({action:'launch'}|{action:'grant';service:string}|{action:'service';service:string;operation:string})>;
export interface InvocationLimits {
  readonly maxActive?:number;
  readonly maxPerCaller?:number;
  readonly maxPerApp?:number;
  readonly maxDurationMs?:number;
  readonly refreshMs?:number;
}
export interface GuardedServices {
  readonly data?:Settings;
  readonly preferences?:Settings;
  readonly [name:string]:GuardedService|Settings|undefined;
}
export type BoundApplication = Application<unknown,GuardedServices>;
export interface SecurityHostOptions {
  readonly registry:RegistryOptions & {readonly store:string;readonly trust:string;readonly audit:string};
  readonly bindings:ReadonlyMap<string,PackageBinding<BoundApplication>>;
  /** Must be synchronous. Only a literal true allows an action. */
  authorize(decision:Authorization):boolean;
  /** Dedicated runtime event log. Defaults to sharing the approval log. */
  readonly activity?:string;
  readonly resources?:ResourceOptions;
  /** Opt in to caller-scoped, signed inter-application dispatch. */
  readonly intents?:IntentOptions;
  readonly limits?:InvocationLimits;
}
export interface AuthorizedCatalog {
  discover():{id:string;label:string}[];
  describe(id:string):PackageReport|undefined;
  /** The host must await the full invocation, for example using ui.push. */
  launch<R>(id:string,push:(app:BoundApplication,services:GuardedServices)=>R):Promise<Awaited<R>>;
}
export interface SecurityHost {
  readonly active:number;
  catalog(caller:CallerIdentity):AuthorizedCatalog;
  /** Recheck active approvals, dependencies, publisher policy, bindings and grants. */
  refresh():void;
  /** End matching live invocations. Deny future access in authorize. */
  revoke(scope:{tenant:string;user:string;app?:string}):void;
  close():void;
}
/** Authenticated host bindings only. No in-process confinement of arbitrary Node.js code. */
export function createSecurityHost(options:SecurityHostOptions):SecurityHost;
