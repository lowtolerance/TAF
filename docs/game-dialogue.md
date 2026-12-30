# Branching dialogue

Use a small graph of named nodes. Each node contains a line of text and
an optional list of choices. Each choice names its destination. A host
supplies the current facts when it renders the menu and when it processes
the answer. [Ashwing](../examples/ashwing/run.js) uses this to offer a
third ending to players who learned about the egg.

```js
import {createDialogue} from '@lowtolerance/taf/game/dialogue'

const talk=createDialogue({
  fate:{speaker:'Mara',text:'Who gets the fire?',choices:[
    {id:'vale',text:'Warm the town',to:'hearth'},
    {id:'share',text:'Share the flame',to:'dawn',
      when:{knowsEgg:true,level:{min:3}}}
  ]},
  hearth:{text:'The hearths blaze.'},
  dawn:{text:'A spark for the nest. A spark for the hearth.'}
})
const facts={knowsEgg:true,level:3}
const state=talk.start('fate')
const menu=talk.view(state,facts)
console.log(menu.choices.map(c=>c.text))
const next=talk.choose(state,'share',facts)
console.log(talk.view(next).text)
```

## Serving choices

- Render the returned `text`, optional `speaker` and visible `choices`.
  Each choice includes its ID and display text. List order follows the
  script. Send the ID back to the host so filtering never renumbers an
  action.
- Conditions require every listed fact. Booleans, strings and finite
  numbers use strict equality. Numeric ranges accept `min`, `max` or both
  with inclusive bounds. A missing fact never matches. Pass a flat record
  of facts drawn from host state.
- The host checks the expected node and turn before applying a command.
  `choose` validates the selection against current facts and throws if the
  choice is hidden or unknown. Apply any consequences and save the new
  state together. Keep facts and side effects in the game.
- Each choice follows one edge and increments `turn`, even for a loop.
  A node without outgoing choices sets `end` to true. A node whose choices
  are temporarily hidden has an empty list and `end` is false. Provide
  a way back or a way for the player to change the facts.

Save the immutable `{version,node,turn}` state. Use `talk.restore(value)`
when loading a trusted save. It validates the node and turn. Keep your
script revision with the save when changing node IDs.

A script can contain up to 1,024 nodes with up to 64 choices per node.
Choice IDs must be unique within a node. Node, choice and fact IDs use
1–128 ASCII letters, digits or `_.:/-`. Use ordinary JSON keys and avoid
reserved names such as `constructor`. Speaker names, node lines and
choice labels allow up to 128, 4,096 and 512 UTF-16 code units respectively.
C0 and C1 controls and DEL are rejected. Wrap the resulting plain text to
fit the caller's terminal.
