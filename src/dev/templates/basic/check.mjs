import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertProgressiveApp } from '@lowtolerance/taf/testing'
import app from './app.js'

test('increment and quit with the same result on every host', async () => {
  await assertProgressiveApp(app, {
    steps:[{key:'enter'}, {key:'tab'}, {key:'enter'}], withdrawAfter:1, expectedResult:1,
    check({tier, step, text}) {
      if (tier !== 'plain' || step === 0) {
        assert.ok(text.includes('Increment'))
        assert.ok(text.includes('Quit'))
      }
      if (tier !== 'plain' || step < 2) assert.ok(text.includes(step ? 'Count  1' : 'Count  0'))
      if (tier === 'plain' && step === 2) assert.match(text, /> button Quit/)
    }
  })
})
