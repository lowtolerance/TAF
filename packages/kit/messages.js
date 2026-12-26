import { createLocale } from '@lowtolerance/taf/locale';

// Pass a caller's locale to the control on each draw. Controllers keep the
// same selection, expanded nodes and bookmarks when the language changes.
export const kitCatalogs = Object.freeze({
  en:Object.freeze({
    'kit.menu':'Menu', 'kit.back':'Back', 'kit.menuHint':'Left/Right change menu   Esc back',
    'kit.tree':'Tree', 'kit.leaf':'leaf', 'kit.empty':'empty',
    'kit.expanded':'expanded', 'kit.collapsed':'collapsed',
    'kit.selection':'{label}, level {level}, {state}', 'kit.emptyTree':'{label} (empty)',
    'kit.divider':'Divider',
    'kit.columns':'{label}, {size} columns. left or right to resize.',
    'kit.rows':'{label}, {size} rows. up or down to resize.',
    'kit.document':'Document', 'kit.following':'Following', 'kit.match':'Match',
  }),
  es:Object.freeze({
    'kit.menu':'Menú', 'kit.back':'Volver', 'kit.menuHint':'Izq/Der cambia menú   Esc vuelve',
    'kit.tree':'Vista de árbol', 'kit.leaf':'hoja', 'kit.empty':'vacío',
    'kit.expanded':'expandido', 'kit.collapsed':'contraído',
    'kit.selection':'{label}, nivel {level}, {state}', 'kit.emptyTree':'{label} (vacío)',
    'kit.divider':'Divisor',
    'kit.columns':'{label}, {size} columnas. Ajusta con las flechas izquierda y derecha.',
    'kit.rows':'{label}, {size} filas. Ajusta con las flechas arriba y abajo.',
    'kit.document':'Documento', 'kit.following':'Siguiendo', 'kit.match':'Coincidencia',
  }),
});

const english = createLocale({catalogs:kitCatalogs});
export function message(locale, key, values) {
  const translated = locale?.text(key,values);
  return translated === undefined || translated === key ? english.text(key,values) : translated;
}
