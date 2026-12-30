import type {AppManifest} from '../services/manifest.js';

export interface SnapshotRelease {
  /** Portable basename relative to the snapshot's directory. */
  readonly file:string;
  readonly sha256:string;
  /** Compressed .tgz size in bytes. */
  readonly size:number;
  readonly manifest:AppManifest;
}
export interface RegistrySnapshot {
  readonly schema:1;
  readonly id:string;
  /** Claimed publisher ID. Hosts establish trust separately. */
  readonly publisher:string;
  readonly visibility:'public'|'private';
  readonly releases:readonly SnapshotRelease[];
}
export interface SnapshotResult {
  readonly snapshot:RegistrySnapshot;
  /** SHA-256 of the exact snapshot file, including whitespace. */
  readonly sha256:string;
}
export interface SnapshotOptions {
  readonly id:string;
  readonly publisher:string;
  readonly visibility:'public'|'private';
  /** One to 256 local sibling .tgz basenames to inspect. */
  readonly archives:readonly string[];
}
/** Validate metadata only. Artifacts are verified separately before installation. */
export function readSnapshot(file:string):SnapshotResult;
/** Inspect local archives without executing them and write a new snapshot exclusively. */
export function writeSnapshot(file:string,options:SnapshotOptions):SnapshotResult;
