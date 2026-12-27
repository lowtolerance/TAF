export interface ApiIndex {
  schema:1;
  version:string;
  modules:{specifier:string;declaration:string;values:string[];types:string[]}[];
  components:{name:string;intrinsic:string|null;props:string}[];
  profiles:typeof import('../term/caps.js').PROFILES;
  examples:string[];
  discovery:{selectors:string[];schemas:string[];diagnostics:string[];examples:string[]};
}
export type ApiQuery = {module:string;symbol?:string}|{component:string}|{schema:string}|{diagnostic:string}|{example:string};
export interface ComponentSpec {
  name:string;
  intrinsic:string|null;
  props:string;
  properties:Record<string,{
    type:string;required:boolean;values?:(string|number|boolean|null)[];
    signatures?:string[];description?:string;overrideKeys?:string[];
  }>;
}
export interface ApiSpec {
  schema:1;
  version:string;
  modules:{
    specifier:string;
    declaration:string;
    symbols:{name:string;category:'type'|'value';kind:string;declarations:{file:string;line:number;signature:string}[]}[];
  }[];
  components:ComponentSpec[];
  schemas:Record<string,Record<string,unknown>>;
  diagnostics:Record<string,string>;
  examples:{name:string;path:string;exportName:string;topics:string[]}[];
}
export function apiIndex():ApiIndex;
/** Query the installed framework by one exact selector, or omit it for the complete reference. */
export function apiSpec(query?:ApiQuery):ApiSpec;
