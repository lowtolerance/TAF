# Cross-board competition and ghosts

Use `@lowtolerance/taf/game/competition` to compare personal bests across
trusted boards. A game can show the path of an earlier runner while another
caller plays the same course. The path is visual. Keep it out of collision,
scoring and the active player roster.

## Share a score

```js
import {createCompetition,createGhost,sampleGhost,restoreCompetition}
  from '@lowtolerance/taf/game/competition'

const rules={game:'harbor/2',season:'winter',seed:17}
const north=createCompetition({...rules,board:'north'})
const south=createCompetition({...rules,board:'south'})

const trail=createGhost({
  game:rules.game,seed:rules.seed,
  points:[{tick:0,x:1,y:3},{tick:4,x:5,y:3},{tick:7,x:5,y:6}],
})
north.submit('rook',12,trail)
south.submit('rook',12)

const packet=JSON.parse(JSON.stringify(north.publish()))
south.receive('north',packet)
const leaders=south.standings() // Both rooks share first place.
const position=sampleGhost(leaders[0].ghost,2) // {tick:2,x:3,y:3}

const saved=JSON.parse(JSON.stringify(south.snapshot()))
const resumed=restoreCompetition(saved)
resumed.receive('north',packet) // false, already applied
```

- Use a versioned game ID, a season ID and a distinct board ID. Give the same
  challenge seed to all boards if the competition runs on a single map.
  Numeric and string seeds are distinct. Without a seed, the season can
  cover several maps. Compare the trail's seed before showing it on a map.
- The host supplies an authenticated account's public alias and a score from
  the authoritative simulation. Use different aliases for unrelated accounts.
  IDs are case-sensitive and accept 1–128 ASCII letters, digits, periods,
  underscores, colons, slashes and hyphens. A score is a safe integer. Higher
  wins. For fastest times, pass negative elapsed ticks.
- `submit` returns true only for a new or strictly improved best. Ties share
  the same rank and leave a gap after the tie. The secondary order is by
  board ID and then player ID in ASCII order. The same alias on two boards
  identifies two players.
- Attach a ghost only with that player's consent. Omitting the third argument
  on a new best publishes just the alias and score. `withdrawGhost(player)`
  removes a trail while keeping the score. Publish the next revision to peers.
  Previously shared copies can remain in archives.

## Exchange and recover

A host handles transport, peer admission and authentication. Derive the
first argument of `receive(sourceBoard,packet)` from that authenticated
connection. Reading the board ID out of the packet would let the sender
choose whose standings it can replace. Never accept a standings packet
directly from a player.

A board publishes its own complete list in player ID order. Each accepted
local edit increments its revision. Exchange directly with each peer.
A receiver can miss revisions and apply a later complete list. It rejects
other rules, a mismatched identity, an empty or stale update, duplicate
players, removed players, lower bests and unexpected fields. A trail can be
withdrawn at the same score. A replacement trail requires a new best.

`receive` and `submit` return false on rejection and preserve the last
accepted state. An optional synchronous `verify({board,player,score,ghost})`
policy must return true for every changed row before an update takes effect.
Use it to check game-specific limits or compare with results independently
computed by the host. Keep it free of side effects. A trail alone cannot
prove that a score was earned.

Store the entire frozen `snapshot()` with the world's trusted state. Commit
it before sending the new revision or acknowledging a received update. Pass
`{verify}` again when calling `restoreCompetition(saved,{verify})`. Policies
are host code and stay out of stored data. Restore validates every row and
rejects a malformed save. Restore from the latest committed snapshot so
previous revision checks survive restarts. If the latest revision is lost,
start a new season to avoid reusing revision numbers.

A competition allows 32 boards including the local one, 256 players per
board, 1 MiB per packet and 4 MiB per snapshot in UTF-8 JSON. Bound incoming
bytes before parsing. A full board can still improve a listed player's best
within the byte budget. For long courses, record fewer samples or submit a
score without a trail.

## Replay just one path

To extract a voluntary trail from a [G6 recording](game-multiplayer.md),
pass an initial frame and subsequent replay frames through the same
projection. Keep the recording on the host. It may contain private commands,
other actors and hidden map data.

```js
import {replayGame} from '@lowtolerance/taf/game/multiplayer'
import {createGhost} from '@lowtolerance/taf/game/competition'

function trailFromRun(recording,rules,seed,actorId) {
  const points=[]
  function record({tick,entities}) {
    const actor=entities.find(row=>row.id===actorId)
    if (!actor) throw Error('Expected the runner in every frame')
    points.push({tick,x:actor.x,y:actor.y})
  }
  record(recording.initial)
  replayGame(recording,{...rules,onFrame:record})
  return createGhost({game:recording.game,seed,points})
}
```

Ghosts contain 1–4,096 samples in strictly increasing nonnegative safe
integer ticks. Supply finite X and Y, with Z on every point or none. Seeds
accept safe integers or nonempty strings up to 128 UTF-16 units.
`sampleGhost(ghost,tick)` returns null outside the recorded time range and
linearly interpolates between adjacent samples. Subtract a delay from the
current simulation tick to start a trail later. For a saved standalone
trail, call `createGhost` once after loading JSON to detach and validate it.

On an ANSI 16 board, round the position to a cell and use a distinct mark
such as `g`. Give the active player and objectives drawing priority. Keep
the same tick for higher color tiers and use fractional coordinates for
pixels. Provide an equivalent reader description when the ghost matters.
