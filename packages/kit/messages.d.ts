import type {createLocale} from '@lowtolerance/taf/locale';

export type KitLocale = Pick<ReturnType<typeof createLocale>, 'text'>;
export const kitCatalogs: Readonly<Record<'en' | 'es', Readonly<Record<string, string>>>>;
