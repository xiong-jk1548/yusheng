import test from 'node:test'
import assert from 'node:assert/strict'
import { world, cycle } from '../research/credit/common.mjs'
import { takeGardenTurn as take } from '../research/credit/fixture.mjs'
import { predict, train } from '../research/credit/shadow.mjs'
test('half blend reproduces archived actions and shadow estimates before delayed updates', () => {
  const a = world(42, 'pairs'),
    b = world(42, 'pairs'),
    arms = {}
  for (let i = 0; i < 40; i++) {
    assert.deepEqual(cycle(a), cycle(b, take, { mix: 0.5 }))
    for (const r of b.garden.steps) {
      const f = b.brain.agents[r.id].events.find((e) => e.kind === 'feedback' && e.intent === r.root)
      const arm = (arms[r.id + r.action] ??= {})
      assert.equal(predict(arm, 'pairs', r.context), f.prior)
      train(arm, 'pairs', r.context, +b.garden.last.bloom)
    }
  }
})
test('forced controls cannot execute unavailable work; forks have no effects on factual state', () => {
  const w = world(41, 'table'),
    a = structuredClone(w)
  assert.throws(() => cycle(a, take, { forced: ['tend', 'tend'] }), /illegal/)
  assert.deepEqual(w, world(41, 'table'))
})
test('zero mixture masks alternate receipts and future weather impulse is hidden at first decision', () => {
  const a = world(43, 'pairs'),
    b = structuredClone(a)
  for (let i = 0; i < 25; i++)
    assert.deepEqual(cycle(a, take, { mix: 0 }), cycle(b, take, { mix: 0, variant: 'invert' }))
  const p = world(9, 'pairs'),
    q = structuredClone(p)
  p.garden.delta = 1
  q.garden.delta = -1
  let x, y
  cycle(p, take, { capture: (v) => (x = v) })
  cycle(q, take, { capture: (v) => (y = v) })
  assert.deepEqual(x, y)
})
