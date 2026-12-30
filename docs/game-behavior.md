# Decisions in TAF Game

Compile a policy once. Give every NPC its own JSON progress component.
Update on simulation ticks and draw the result for each caller. An ANSI 16
guard might switch from `g` to `!` on alarm. Other views can choose new art
from the same state. Communicate the alarm in the reading description too.

## State machines

This guard investigates a sound for three updates. Sight has priority over
the search timer. Install perception before this system so the guard reads
current evidence.

```js
import {createStateMachine,createWorld} from '@lowtolerance/taf/game'

const guard = createStateMachine({
  initial:'patrol',
  any:[{to:'chase',when:senses=>senses.seen}],
  states:{
    patrol:[{to:'search',when:senses=>senses.heard}],
    search:[{to:'patrol',when:(_,ticks)=>ticks>=3}],
    chase:[{to:'search',when:senses=>!senses.seen}],
  },
})

const world = createWorld()
const id = world.spawn({mode:guard.start(),senses:{seen:false,heard:true}})
world.system('decide',w=>{
  for (const agent of w.query('mode','senses')) {
    w.set(agent,'mode',guard.step(w.get(agent,'mode'),w.get(agent,'senses')))
  }
})
world.step()
// world.get(id,'mode') is {state:'search',ticks:1}
```

`start()` returns the initial state with zero completed ticks. Each
`step(previous, context)` checks global rules in order, followed by rules
for the current state. The first true predicate wins. A predicate receives
the context, completed ticks and state name. A different state starts at
one tick. Staying in place or matching a self transition increments the
existing count. A single step never chains transitions.

## Behavior trees

Use a selector to prioritize activities and a sequence to order tasks.
A running action can continue across ticks without repeating earlier work.

```js
import {createBehaviorTree} from '@lowtolerance/taf/game'

const patrol = createBehaviorTree({selector:[
  {reactive:true,sequence:[
    {condition:c=>c.seen},
    {action:c=>{ c.intent='pursue'; return 'running' }},
  ]},
  {sequence:[
    {action:c=>{ c.intent='scan'; return 'success' }},
    {action:(c,elapsed)=>{
      if (elapsed<2) return 'running'
      c.intent='move'
      return 'success'
    }},
  ]},
]})
const context = {seen:false,intent:'idle'}
let progress = patrol.step(patrol.start(),context)
context.seen = true
progress = patrol.step(progress,context)
// context.intent is 'pursue'. The abandoned scan restarts on reentry.
```

- An action returns `'success'`, `'failure'` or `'running'`. Its second
  argument counts preceding consecutive ticks running this action, starting
  at zero. A condition must return a boolean.
- A selector tries children until one succeeds or runs. It checks higher
  priorities each tick by default. Set `reactive:false` to resume directly.
- A sequence runs children until one fails or runs. It resumes the running
  child by default. Set `reactive:true` to recheck earlier guards on every
  tick. Earlier actions in a reactive sequence can repeat.
- The returned `{status,path,ticks}` records the active child indices and
  timer. A finished tree starts at the root next tick. An interrupted
  branch loses its timer. Store durable work, cooldowns and intentions in
  separate components. Clear transient intentions at the start of a tick.

## Utility choices

```js
import {createUtilitySelector} from '@lowtolerance/taf/game'

const choose = createUtilitySelector([
  {id:'repair',score:c=>c.tools ? 100-c.hp : null},
  {id:'guard',score:c=>c.alarm ? 80 : 10},
])
choose({hp:40,tools:true,alarm:false}) // 'repair'
```

Every scorer runs once. Return a finite number or `null` for unavailable
actions. Highest score wins, including negative scores. Ties favor the
first declaration. The selector returns `null` if nothing is eligible.

## Replaying decisions

Store progress using the [world APIs](game-world.md). Recreate matching
policy definitions when loading. Changing the order of tree children can
change the meaning of saved paths. Migrate or reset progress after such
changes. Use the same input order and seeded randomness for deterministic
replay. Keep callbacks synchronous and bound their work. Exceptions stop
the update and leave prior writes to the supplied context intact.

Names accept 1–64 ASCII letters, digits and `_.:/-`. A machine supports up
to 1,024 states and 4,096 rules in total. A tree can contain up to 1,024
nodes and 64 levels. A utility selector accepts 1–1,024 unique choices.
