import type {PackageReport} from './store.js';
import type {PackageInventory} from './inventory.js';

export interface PackagePolicy {
  /** Optional ceiling on approved service names. An empty array disallows all grants. */
  readonly allowServices?: readonly string[];
  /** Maximum combined size of uncompressed regular files, including metadata. */
  readonly maxBytes?: number;
  /** Maximum regular file count, including metadata. */
  readonly maxFiles?: number;
  readonly denyDowngrade?: boolean;
  readonly requirePlain?: boolean;
  /** Require an unchanged storage schema relative to the active or last removed version. */
  readonly denyStorageChange?: boolean;
}
type Declaration = 'required'|'optional'|'absent';
export interface PolicyReport {
  readonly permissions: readonly {
    readonly service:string;
    readonly before:Declaration;
    readonly after:Declaration;
    readonly wasGranted:boolean;
    readonly granted:boolean;
  }[];
  readonly dependencies: readonly {
    readonly id:string;
    readonly before?:string;
    readonly after?:string;
  }[];
  readonly direction:'new'|'upgrade'|'downgrade'|'same'|'remove';
  readonly warnings:readonly string[];
  readonly blockers:readonly string[];
  readonly policy:PackagePolicy;
}
export function evaluatePolicy(candidate:PackageReport|undefined, current:PackageReport|undefined,
  inventory:PackageInventory|undefined, policy?:PackagePolicy):PolicyReport;
