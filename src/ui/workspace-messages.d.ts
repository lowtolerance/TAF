import type {createLocale} from '../services/locale.js';

export type KitLocale = Pick<ReturnType<typeof createLocale>, 'text'>;
export const kitCatalogs: Readonly<Record<'en' | 'es', Readonly<Record<string, string>>>>;
export function message(locale:KitLocale|undefined,key:string,values?:Readonly<Record<string,string|number>>):string;
