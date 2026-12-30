export interface SQLiteGameStore {
  /** A detached immutable record. A missing key returns null. */
  load(key:string):{readonly version:number;readonly value:unknown}|null;
  /** Zero creates a key. False indicates a stale version. Invalid data and I/O failures throw. */
  commit(key:string,expectedVersion:number,value:unknown):boolean;
  /** Release the handle. Safe to call more than once. */
  close():void;
}
/** Host-only. Use a dedicated, trusted local SQLite file. */
export function openGameStore(path:string,options?:{
  /** Independent key space in this file. Defaults to "default". */
  namespace?:string;
  /** Lock wait in milliseconds, 0–5000. Defaults to 150. */
  busyMs?:number;
}):SQLiteGameStore;
