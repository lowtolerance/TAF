import type { DatabaseSync } from 'node:sqlite';
export type Json = null | string | number | boolean | Json[] | {[key:string]:Json};
export interface SettingsAdapter {
  load(key:string): string | undefined;
  save(key:string, before:string | undefined, value:string): boolean;
}
export interface Settings {
  read(): {schema:number; revision:number; data:Json};
  update(schema:number, change:(data:Json, previousSchema:number)=>Json, options?:{expectedRevision?:number}): number;
}
export function memorySettings(): SettingsAdapter;
export function sqliteSettings(db: DatabaseSync): SettingsAdapter;
export function createSettings(options?:{adapter?:SettingsAdapter;maxBytes?:number}): {
  open(scope:{app:string;tenant:string;user:string;kind?:'preferences'|'data';signal?:AbortSignal}): Settings;
};
