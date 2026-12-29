import type {Group3D,Material} from './scene.js';

export interface OBJOptions {
  /** Own properties only. Material library paths are never read. */
  materials?: Readonly<Record<string,number | Material>>;
  /** Fallback for unnamed faces and unmapped material names. Defaults to white. */
  material?: number | Material;
  /** Convert bottom-left OBJ UVs to top-left TAF texture coordinates. Defaults to true. */
  flipV?: boolean;
}

/** Attach one group on success. Malformed or oversized input leaves the parent unchanged. */
export function importOBJ(parent:Group3D, source:string, options?:OBJOptions):Group3D;
