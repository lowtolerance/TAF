import type {PublisherProof} from '../security/publishers.js';
import type {PackagePlan,PackagePolicy} from '../packages/store.js';
import type {RegistryCandidate,DependencyResolution} from './resolve.js';

export {readSnapshot,writeSnapshot} from './snapshot.js';
export type {RegistrySnapshot,SnapshotOptions,SnapshotRelease,SnapshotResult} from './snapshot.js';
export type {DependencyResolution,DependencyBlocker,DependencyStep} from './resolve.js';

export interface RegistryOptions {
  /** One to eight local paths. The registry re-reads them on each operation. */
  readonly sources:readonly string[];
  /** Operator-supplied repository IDs mapped to independently verified snapshot SHA-256 digests. */
  readonly pins?:Readonly<Record<string,string>>;
  /** Denied archive SHA-256 digests, including installed dependencies. */
  readonly revoked?:readonly string[];
  readonly target?:'1.3.0'|'1.4.0'|'1.5.0';
  /** Existing or prospective store directory. Required for updates, plan and apply. */
  readonly store?:string;
  /** Operator-owned trust JSON enables verification of each pinned snapshot's .sig.json file. */
  readonly trust?:string;
  /** Signed plans and writes require both an operator ID and a protected local audit path. */
  readonly audit?:string;
  readonly actor?:string;
}
export interface RegistryOrigin {
  readonly id:string;
  readonly publisher:string;
  readonly visibility:'public'|'private';
  readonly sha256:string;
  readonly pinned:boolean;
  readonly proof?:PublisherProof;
}
export interface RegistryRelease extends RegistryCandidate {
  readonly size:number;
  readonly compatible:boolean;
  readonly pinned:boolean;
  readonly revoked:boolean;
  readonly ambiguous:boolean;
  /** Eligible for review. Artifact verification and policy checks occur during plan. */
  readonly eligible:boolean;
  readonly installed?:{readonly version:string;readonly sha256:string};
  readonly update:boolean;
}
export interface RegistryQuery {
  readonly id?:string;
  readonly search?:string;
  readonly compatibleOnly?:boolean;
  readonly updatesOnly?:boolean;
}
export interface RegistryListing {
  readonly sources:readonly RegistryOrigin[];
  readonly releases:readonly RegistryRelease[];
}
export interface RegistrySelection {
  /** Supply a resolved step to check the expected archive digest as well. */
  readonly sha256?:string;
  readonly id:string;
  readonly version:string;
  readonly source:string;
}
export interface RegistryRequest extends RegistrySelection {
  readonly grants?:readonly string[];
  readonly policy?:PackagePolicy;
}
export interface RegistryPlan extends PackagePlan {
  readonly origin:RegistryOrigin;
}
export interface PackageRegistry {
  discover(query?:RegistryQuery):RegistryListing;
  /** Read-only dependency order. Re-plan each step against the current store. */
  resolve(selection:RegistrySelection):DependencyResolution;
  plan(request:RegistryRequest):RegistryPlan;
  /** Apply one unchanged decision. Use the ID from registry.plan, never a package plan ID. */
  apply(request:RegistryRequest,reviewId:string):RegistryPlan;
}
export function createRegistry(options:RegistryOptions):PackageRegistry;
