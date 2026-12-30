# Progression · experimental 1.7

A character starts at level one with zero XP and zero unspent points.
Specify cumulative experience thresholds for levels two and higher.
The host can award several levels at once, such as when settling a
quest completed during another player's shift.

```js
import {createProgression, gainExperience, canLearn, learnSkill, experienceToNext}
  from '@lowtolerance/taf/game/progression'

let hero = createProgression({
  thresholds: [10, 30, 60],
  pointsPerLevel: 2,
  skills: {
    guard: {max: 2},
    parry: {max: 1, level: 3, cost: 2, requires: {guard: 2}}
  }
})
hero = gainExperience(hero, 30)
for (const skill of ['guard', 'guard', 'parry']) {
  if (canLearn(hero, skill)) hero = learnSkill(hero, skill)
}
const remaining = experienceToNext(hero)
```

The hero reaches level three, spends four points and needs 30 XP to
reach level four. Read `hero.ranks.guard ?? 0` to drive a game-specific
armor bonus. A missing rank means the skill is unlearned. This module
provides the rules for learning skills. Your game translates ranks into
abilities, effects and dialogue choices.

## Curves and skills

- Thresholds are strictly increasing positive safe integers. An empty
  threshold list fixes the level at one. XP continues accumulating at the
  final level and `experienceToNext` returns `null`.
- `pointsPerLevel` defaults to one. Each skill has a positive maximum
  rank. Both its minimum level and the point cost for each rank default
  to one. The skill list may contain up to 256 definitions.
- Every prerequisite must name an existing skill and a positive, attainable
  rank within that skill's maximum. The dependency graph must be acyclic.
  Choose a point budget that permits the intended builds.
- `learnSkill` buys one rank or returns `null` when the character cannot
  learn it. Recheck eligibility on the host when the player submits a choice.
- XP awards are nonnegative safe integers. Invalid awards and counter
  overflow throw. Persist the result with the event that earned it to keep
  an event replay from paying out twice.

Snapshots are immutable. `restoreProgression(saved)` validates the saved
curve, dependencies, level, learned ranks and remaining points. Keep the
host's rules authoritative when loading saves from older game versions.
