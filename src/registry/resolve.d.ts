import type {AppManifest} from '../services/manifest.js';
import type {PackageReport} from '../packages/store.js';

export interface RegistryCandidate {
  readonly source:string;
  readonly manifest:AppManifest;
  readonly sha256:string;
  readonly compatible?:boolean;
  readonly size?:number;
}
export interface DependencyStep {
  readonly id:string;
  readonly version:string;
  readonly source:string;
  readonly sha256:string;
}
export interface DependencyBlocker {
  readonly code:'VERSION_CONFLICT'|'DEPENDENCY_CYCLE'|'CATALOG_LIMIT'|'AMBIGUOUS_PIN'|
    'VERSION_PINNED'|'MISSING_PIN'|'REVOKED'|'INCOMPATIBLE'|'REVERSE_PIN';
  readonly id:string;
  readonly version:string;
  readonly requiredBy?:string;
}
export interface DependencyResolution {
  /** Suggested order for individual reviews, empty if any dependency is blocked. */
  readonly steps:readonly DependencyStep[];
  readonly blockers:readonly DependencyBlocker[];
}
export function resolveDependencies(root:RegistryCandidate, available:readonly RegistryCandidate[],
  installed:readonly PackageReport[], revoked?:ReadonlySet<string>,admitted?:(report:PackageReport)=>unknown):DependencyResolution;
