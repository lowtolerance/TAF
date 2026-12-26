import { Button, Column, Text } from '@lowtolerance/taf'

// The view only needs values and callbacks. The app owns the session state.
/** @param {{value: number, onIncrement(): void, onQuit(): void}} props */
export function Counter({value, onIncrement, onQuit}) {
  return (
    <Column gap={1}>
      <Text align="center">Count  {value}</Text>
      <Button onActivate={onIncrement}>Increment</Button>
      <Button onActivate={onQuit}>Quit</Button>
    </Column>
  )
}
