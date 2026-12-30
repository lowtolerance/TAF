export type RuntimeProfile = 'core' | 'ui' | 'web' | 'full';

/** Write a dependency-closed @lowtolerance/taf package into a new directory. */
export function buildRuntimePackage(options: {
  directory: string;
  profile?: RuntimeProfile;
  /** Additional runtime subpaths without the leading './', or 'voxel'. */
  features?: readonly string[];
}): {
  directory: string;
  profile: RuntimeProfile;
  features: string[];
  files: number;
  /** Uncompressed size, including declarations, manifest and license. */
  bytes: number;
  exports: string[];
};
