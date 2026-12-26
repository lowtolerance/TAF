import {Button, Container, Stack, Text, runView, useState} from '@lowtolerance/taf';
import type {AppView} from '@lowtolerance/taf/runtime';
import type {Settings} from '@lowtolerance/taf/settings';
import type {Audio} from '@lowtolerance/taf/audio';
import {createReader, DocumentView} from '@lowtolerance/taf-kit';

type Services = {preferences: Settings; audio?: Pick<Audio, 'play'>};

function Tally({preferences, audio}: Services) {
  const [count, setCount] = useState(() => {
    const {data} = preferences.read();
    return typeof data === 'number' ? data : 0;
  });
  function record() {
    preferences.update(1, () => count + 1);
    setCount(count + 1);
    audio?.play('click', {channel:'effects'});
  }
  return <Button id="record" autoFocus onActivate={record}>Herons {count}</Button>;
}

export default function watch(ui: AppView<Services>) {
  const guide = createReader('Look near the reeds for a long neck and a dagger-shaped bill.');
  return runView(ui, ({focused, encoding}) =>
    <Container>
      <Stack grow={1} gap={1} responsive={{wide:{direction:'row'}}}>
        <Tally {...ui.services} />
        <Container grow={1}>{({cols, rows}) =>
          <DocumentView id="guide" reader={guide} w={cols} h={rows} focused={focused}
            accessibleLabel="Field notes" wrap="word" encoding={encoding} />
        }</Container>
        <Text>Enter adds one. Q quits.</Text>
      </Stack>
    </Container>,
    {onKey({key}, {exit}) { if (key.name === 'char' && key.ch === 'q') exit(); }});
}
