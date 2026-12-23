import type {MeasureProfile} from '../term/measure.js';
export interface DocumentBlock {id:string; text:string}
export interface Anchor {id:string; offset:number}
export interface Page {lines:(DocumentBlock & Anchor)[];next?: Anchor}
export function createDocument(blocks:Iterable<DocumentBlock>):{
  viewport(options:{width:number;height:number;profile:MeasureProfile;anchor?:Anchor}):Page;
  find(query:string,after?:Anchor):Anchor | undefined;
};
