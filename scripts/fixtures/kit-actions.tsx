// Standalone post-freeze consumer. No DOM, Node or framework source imports.
import { Column, Text, createView } from '@lowtolerance/taf';
import { createLocale } from '@lowtolerance/taf/locale';
import { Screen } from '@lowtolerance/taf/term/screen';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import { ActionStrip, RailPane, kitCatalogs } from '@lowtolerance/taf-kit';

const locale = createLocale({locale:'es-MX',catalogs:kitCatalogs});
const screen = new Screen(40,12);
const commands = createCommands([{id:'page.home',label:'Inicio',run() {}}]);
let width = 12;
const compact = createView({initialFocus:'actions'});
compact.draw(screen,
  <Column>
    <ActionStrip id="actions" commands={commands} moreLabel="Más" keep={['page.home']} onMore={() => {}} />
    <RailPane locale={locale} id="resize" w={40} h={11} size={12} open minMain={20} minRail={10}
      onResize={n => { width = n; }}>
      {({w,paired}) => <Text>{paired ? 'Main '+w : 'Only'}</Text>}
      {({w}) => <Text>Rail {w}</Text>}
    </RailPane>
  </Column>);
if (compact.focused !== 'actions/page.home' || !screen.ch.join('').includes('Rail 12'))
  throw Error('Packed strip or rail failed to mount');

if (!renderPlain(compact.describe()).includes('Divisor'))
  throw Error('The compact rail lost its localized divider description');
await compact.dispatch({name:'tab'});
await compact.dispatch({name:'left'});
if (width !== 13) throw Error('Packed rail did not resize');
compact.dispose();
