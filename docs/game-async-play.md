# Asynchronous turns and player missions

Use `@lowtolerance/taf/game/async-play` inside your host's game reducer.
Players can take turns days apart or hire another player to do work while
they are away. Each accepted action returns an immutable JSON snapshot.
The caller supplies authenticated player IDs and integer milliseconds from
the host clock. No timer, connection or callback travels in a save.

## Take a turn

```js
import {createTurns,advanceTurns,playTurn,resignTurn} from '@lowtolerance/taf/game/async-play'

const day=86_400_000
const start=createTurns({players:['ada','ben','cal'],now:0,turnMs:day})
const moved=playTurn(start,{player:'ada',turn:1,now:10})
const saved=JSON.stringify(moved)
const awake=advanceTurns(JSON.parse(saved),day+20)
// Ben's deadline was day+10. Cal now holds turn 3.
const left=resignTurn(awake,{player:'ben',turn:3,now:day+21})
const win=playTurn(left,{player:'cal',turn:4,now:day+22,winner:'cal'})
```

Show `current`, `turn` and `deadline` in the caller's text view. Send the
observed turn token back with a move. On the host, check that the move
obeys the game rules and save the new board and turn state together.
Only the host determines the optional `winner`. Omit it to continue,
supply an active player ID to finish or use null for a draw.

- Start with 2–256 distinct players in play order. The first holds token 1.
  Each accepted play starts a fresh time allowance for the next player.
- At the exact deadline the turn has expired. `advanceTurns` calculates
  all missed turns in one rotation, retaining the original schedule.
  The token advances even if the same player comes around again.
- A player may resign during another player's turn. The remaining time
  stays unchanged and the token advances, invalidating outstanding moves.
  Resigning on one's own turn gives the next player a full allowance.
  The final player wins automatically.
- Once `finished` is true, `current` and `deadline` are null. A null
  `winner` then means a draw. Future actions are rejected.

## Pay a player for a mission

```js
import {
  createMissionBoard,postMission,claimMission,completeMission,advanceMissions,
} from '@lowtolerance/taf/game/async-play'

const funds=createMissionBoard({balances:{ada:10,ben:0},now:0})
const posted=postMission(funds,{
  player:'ada',id:funds.nextId,now:10,expires:500,
  objective:{kind:'build',x:3,y:8},reward:4,
})
const claimed=claimMission(posted,{player:'ben',id:1,now:12})
const restored=advanceMissions(JSON.parse(JSON.stringify(claimed)),400)
const structures=[{owner:'ben',x:3,y:8,at:350}]
const paid=completeMission(restored,{player:'ben',id:1,now:401},(goal,job)=>
  goal.kind==='build' && structures.some(s=>s.owner===job.assignee &&
    s.at>=job.created && s.x===goal.x && s.y===goal.y))
console.log(paid.balances) // {ada:6,ben:4}
```

Postings debit the publisher's balance immediately. The board always
conserves its initial supply across balances and escrow. Include the observed
`nextId` in a posting to reject duplicate submissions. Only a different
account may claim the work. Only the publisher may `cancelMission`, using
`{player,id,now}` while the posting remains open. Cancellation refunds
the publisher. A claim protects the promised reward until expiry.

`completeMission` accepts only the assignee and a synchronous host check
returning true. Look up evidence in the authoritative world. For example,
use the structures recorded by the host. Validate the allowed objective
kinds, coordinates, prices and expiry windows before posting. Treat any
text in an objective as untrusted caller input. Publish only fields the
viewer may see.

`advanceMissions` refunds every open or claimed mission due at or before
`now`, even if nobody was connected. Keep a separate scheduled event if
your game should notify the owner at that time. The board tracks 1–512
accounts and up to 256 missions. Each additional posting retires the oldest
settled record if full. It fails if all 256 still hold funds. IDs keep
increasing, so a retired mission cannot be claimed or paid a second time.

## Commit and recover

- Validate a restored snapshot with its advance function at the saved
  time or later. Invalid snapshots, clock rollback during an advance and
  unsafe arithmetic throw. Times, tokens, balances and rewards use safe
  integers. Turn length and reward must be positive.
- IDs and objective kinds allow 1–128 ASCII letters, digits, underscores,
  periods, colons, slashes and hyphens. JSON keys cannot be `constructor`,
  `prototype`, `__proto__` or `toJSON`. Each objective is a plain JSON
  object with a `kind`, up to 2 KiB and six nesting levels.
- An illegal, expired or duplicate action returns null. Successful actions
  include catch-up through their timestamp. If an action fails, save any
  needed time advancement separately. In particular, a late attempt to
  complete a mission cannot both fail and return a new refunded snapshot.
- A [persistent world](game-persistent.md) can save these snapshots in
  its game state. Use `operation.player` and `operation.at` for identity
  and time. Return undefined from its reducer to reject an invalid move.
  Store the turn or mission result and related world changes in one commit.
  An optimistic retry can call a predicate again, so keep it pure.
  Issue external notifications only after commit. Reusing an older
  snapshot outside this transaction can duplicate a payout.
