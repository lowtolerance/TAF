import type {PackagePolicy,PolicyReport} from './policy.js';
import type {PackageInventory} from './inventory.js';
export type {PackagePolicy,PolicyReport} from './policy.js';
export type {PackageInventory} from './inventory.js';
import type {AppManifest, Catalog} from '../services/manifest.js';

export class PackageError extends Error {}
export interface PackageReport {
  readonly manifest: AppManifest;
  readonly sha256: string;
  /** Operator approvals for this exact release. Runtime access also requires host policy. */
  readonly grants: readonly string[];
  readonly missing: readonly string[];
  readonly files: number;
  /** Compressed archive size in bytes. */
  readonly size: number;
  readonly previous?: string;
}
export interface PackageApproval {
  sha256: string;
  grants?: readonly string[];
}
export interface PackageChange extends PackageApproval {
  dryRun?: boolean;
}
export interface PackageCatalog<A> extends Catalog<A> {
  describe(id:string): PackageReport | undefined;
}
export interface PackageBinding<A> {
  entry:string;
  version:string;
  sha256:string;
  app:A;
}
export type PackageRequest = {readonly policy?:PackagePolicy} & (
  | ({readonly action:'install'; readonly file:string} & PackageApproval)
  | ({readonly action:'rollback'; readonly id:string} & PackageApproval)
  | {readonly action:'remove'; readonly id:string}
);
export interface PackagePlan extends PolicyReport {
  readonly schema:1;
  readonly action:PackageRequest['action'];
  readonly target:'1.3.0'|'1.4.0'|'1.5.0';
  /** Identifies the decision for this exact store snapshot. Does not authenticate the operator or publisher. */
  readonly reviewId:string;
  readonly ready:boolean;
  /** Active release, or the most recently removed baseline under retained. */
  readonly current?:PackageReport;
  readonly retained?:PackageReport;
  readonly candidate?:PackageReport;
  readonly inventory:PackageInventory;
  /** Verified exact pins reachable from this candidate in the proposed store. */
  readonly resolved:readonly {
    readonly id:string;
    readonly version:string;
    readonly sha256:string;
    readonly size:number;
    readonly manifest:AppManifest;
    readonly grants:readonly string[];
  }[];
  readonly conflicts:readonly {
    readonly id:string;
    readonly dependency:string;
    readonly expected:string;
    readonly actual?:string;
  }[];
}
export interface PackageStore {
  /** Read-only, including on first use. Requires trusted digests for install and rollback. */
  plan(request:PackageRequest):PackagePlan;
  /** Re-evaluate the operator's request under the writer lock, then commit only an unchanged ready plan. */
  apply(request:PackageRequest,reviewId:string):PackagePlan;
  review(file:string, options:PackageApproval): PackageReport;
  install(file:string, options:PackageChange): PackageReport;
  rollback(id:string, options:PackageChange): PackageReport;
  remove(id:string, options?:{dryRun?:boolean}): PackageReport;
  list(): PackageReport[];
  history(id:string): PackageReport[];
  /** Returns a detached copy of a file from the active verified release. */
  readFile(id:string, sha256:string, name:string): Uint8Array;
  /** Create one catalog per caller. Recheck host authorization at every launch. */
  catalog<A extends (...args:never[])=>unknown>(
    entries:ReadonlyMap<string,PackageBinding<A>>,
    authorize?:(id:string)=>ReadonlyMap<string,unknown> | undefined
  ): PackageCatalog<A>;
}
export function createPackageStore(directory:string, options?:{target?:'1.3.0'|'1.4.0'|'1.5.0'}): PackageStore;
