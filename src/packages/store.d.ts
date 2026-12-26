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
export interface PackageStore {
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
export function createPackageStore(directory:string, options?:{target?:'1.3.0'|'1.4.0'}): PackageStore;
