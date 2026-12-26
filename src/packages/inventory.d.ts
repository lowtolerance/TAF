export interface PackageInventory {
  /** Sum of regular-file bytes, excluding tar headers and padding. */
  readonly bytes:number;
  /** Exact paths under the wrapper, sorted in ASCII order. */
  readonly entries:readonly {
    readonly path:string;
    readonly size:number;
    readonly sha256:string;
    readonly change:'added'|'changed'|'unchanged';
  }[];
  readonly removed:readonly string[];
  /** Advisory codes. An empty list does not establish package safety. */
  readonly warnings:readonly ('HIDDEN_FILE'|'NATIVE_ADDON'|'NODE_MODULES'|
    'NPM_INVALID'|'NPM_OVERSIZE'|'NPM_SCRIPTS')[];
}

export function inventory(files:ReadonlyMap<string,Uint8Array>,previous?:PackageInventory):PackageInventory;
