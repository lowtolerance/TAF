export type RuntimeApp = 'craft' | 'physics-lab' | 'game-studio' | 'ashwing';
export type RuntimeProfile = 'core' | 'ui' | 'web' | 'full';

export interface RuntimePackageOptions {
  directory: string;
  /** Defaults to ui for an app preset and core otherwise. */
  profile?: RuntimeProfile;
  /** Union of the entry points used by these examples. Does not copy their source. */
  apps?: readonly RuntimeApp[];
  /** Additional runtime subpaths without the leading './', 'voxel' for world only, or 'voxel/full' for the renderer and world. */
  features?: readonly string[];
}
export interface RuntimePackageReport {
  directory: string;
  profile: RuntimeProfile;
  features: string[];
  apps: RuntimeApp[];
  files: number;
  /** Uncompressed size, including declarations, manifest and license. */
  bytes: number;
  exports: string[];
  /** Digest of sorted, NUL-delimited paths and their binary SHA-256 file digests. */
  sha256: string;
}
/** Write the runtime to a new directory, without installing any peer packages. */
export function buildRuntimePackage(options: RuntimePackageOptions): RuntimePackageReport;
/** Compare all the files of a staged runtime against this SDK without executing them. */
export function verifyRuntimePackage(options: RuntimePackageOptions): RuntimePackageReport;
