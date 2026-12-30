export type Message = string | Partial<Record<Intl.LDMLPluralRule,string>>;
export function createLocale(options?:{
  locale?:string; fallback?:string; timeZone?:string;
  catalogs?:Readonly<Record<string,Readonly<Record<string,Message>>>>;
}): {
  readonly locale:string;
  text(key:string, values?:Readonly<Record<string,string|number>>):string;
  number(value:number):string;
  date(value:Date|number):string;
};
