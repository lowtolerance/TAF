export interface AppManifest {
  readonly schema: 1;
  readonly id: string;
  readonly label: string;
  readonly entry: string;
  readonly version: string;
  readonly taf: string;
  readonly storageSchema?: number;
  readonly lifecycle?: Readonly<{policy:'resume'|'drain'; checkpointSchema?:number}>;
  readonly accessibility?: Readonly<{plain:boolean}>;
  readonly requires: readonly string[];
  readonly optional: readonly string[];
  readonly actions: readonly string[];
  readonly panels: readonly string[];
  readonly events: readonly string[];
  readonly locales: readonly string[];
  readonly dependencies: Readonly<Record<string,string>>;
}
export interface ManifestOptions {target?:string}
export interface Catalog<A> {
  discover(): {id:string; label:string}[];
  launch<R>(id:string, push:(app:A,services:Readonly<Record<string,unknown>>)=>R): R;
}
export function parseManifest(json:string, options?:ManifestOptions): AppManifest;
export function createCatalog<A extends (...args:never[])=>unknown>(
  descriptors:Iterable<string>, entries:ReadonlyMap<string,{entry:string;version:string;app:A}>,
  authorize?:(id:string)=>ReadonlyMap<string,unknown>|undefined, options?:ManifestOptions
): Catalog<A>;
