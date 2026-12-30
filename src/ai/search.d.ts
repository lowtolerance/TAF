import type {DatabaseSync} from 'node:sqlite';
import type {Identity} from '../services/host.js';
import type {AgentTool} from './agent.js';

export interface EmbeddingProvider {
  readonly id:string;
  embed(text:string, options:{signal:AbortSignal}):Promise<readonly number[]>;
}
export type SearchKind = 'message'|'document'|'file'|'app';
export type SearchScope = 'user'|'app';
export type SearchMode = 'keyword'|'hybrid'|'fallback';
export interface SearchRecord {
  id:string;
  kind:SearchKind;
  title:string;
  text:string;
}
export interface SearchSource {
  readonly id:string;
  readonly app:string;
  readonly kind:SearchKind;
  readonly scope:SearchScope;
}
export interface SearchHit extends SearchSource {
  readonly title:string;
  readonly snippet:string;
  readonly score:number;
}
export interface SearchResult {
  mode:SearchMode;
  hits:SearchHit[];
}
export interface SearchSession {
  readonly signal:AbortSignal;
  query(text:string,options?:{signal?:AbortSignal;limit?:number;kind?:SearchKind}):Promise<SearchResult>;
  resolve(hit:SearchHit):SearchHit|undefined;
}
export interface SearchWriter {
  put(record:SearchRecord,options?:{signal?:AbortSignal;semantic?:boolean}):Promise<{revision:number;mode:SearchMode}>;
  remove(id:string):boolean;
  clear():number;
}
export interface SearchIndex {
  writer(identity:Identity,options?:{scope?:SearchScope}):SearchWriter;
  open(identity:Identity,options?:{
    apps?:readonly string[];
    semantic?:boolean;
    authorize?:(source:SearchSource,identity:Identity)=>boolean;
  }):SearchSession;
}
export function createSearchIndex(options?:{
  database?:DatabaseSync;
  enabled?:boolean;
  provider?:EmbeddingProvider;
  timeoutMs?:number;
  minSimilarity?:number;
}):SearchIndex;
export function searchTool(session:SearchSession):AgentTool;
