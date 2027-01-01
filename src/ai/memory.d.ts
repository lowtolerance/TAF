import type {Identity} from '../services/host.js';
import type {SettingsAdapter} from '../services/settings.js';
import type {Message} from './index.js';

export type MemoryIdentity = Pick<Identity,'tenant'|'app'|'user'|'signal'>;
export interface MemoryScope {
  readonly signal:AbortSignal;
  read():{revision:number;notes:{id:number;text:string}[];messages:Message[]};
  remember(text:string):number;
  forget(id:number):boolean;
  clear(expectedRevision?:number):void;
}
export interface AIMemory extends MemoryScope {
  begin(input:Message[]): {
    messages:Message[];
    /** Recheck live agent grants after any host reads, immediately before writing. */
    commit(reply:string,beforeSave?:()=>void):void;
  };
}
export interface MemoryStore {
  open(identity:MemoryIdentity,options?:{appNotes?:boolean;shared?:readonly string[]}):AIMemory;
  app(identity:MemoryIdentity):MemoryScope;
  shared(identity:MemoryIdentity,group:string):MemoryScope;
}
export function createMemoryStore(options?:{adapter?:SettingsAdapter;ttlMs?:number}):MemoryStore;
