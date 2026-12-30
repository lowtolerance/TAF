import { Container, ContainerQuery, Stack, Text, Editor, useContainerSize, useViewportSize,
  matchesSize, createView, type Breakpoints, type LayoutInspection } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const breakpoints:Breakpoints = {room:{minCols:12,minRows:3}};
function Details() {
  const size = useContainerSize();
  const viewport = useViewportSize();
  if (size.cols!==12 || viewport.cols!==20) throw Error('Unexpected size');
  return <Stack direction="column" responsive={{room:{direction:'row',gap:1}}}>
    <ContainerQuery minRows={3} otherwise="X">
      <Text minW={2} maxW={5} priority={1} shrink={2} wrap="grapheme">ready</Text>
    </ContainerQuery>
    <Text hidden responsive={{room:{hidden:false}}}>ok</Text>
  </Stack>;
}
const view = createView();
const screen = new Screen(20,4);
view.draw(screen,<Container w={12} breakpoints={breakpoints}>
  {size=>matchesSize(size,breakpoints.room) && <Details/>}
</Container>);
const record:LayoutInspection | undefined = view.inspect().layout?.[0];
if (!screen.ch.join('').startsWith('ready ok') || !record?.active.includes('room')) throw Error('Unexpected frame');
view.dispose();

// @ts-expect-error cell constraints are integers, never CSS strings
const invalid = <Stack responsive={{wide:{minW:'10%'}}} />;
// @ts-expect-error cannot patch handlers from a breakpoint
const unsupported = <Text responsive={{compact:{onKey:()=>{}}}} />;
// @ts-expect-error text and flow wrapping are distinct
const wrongWrap = <Text responsive={{wide:{wrap:true}}}/>;
// @ts-expect-error only flow containers change direction
const wrongDirection = <Editor responsive={{wide:{direction:'row'}}}/>;
