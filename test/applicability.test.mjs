import test from 'node:test'
import assert from 'node:assert/strict'
import { environment, learner, simulate, names, count } from '../src/applicability.mjs'
test('archive is metered by identity, absent for A/C and never silently substituted', () => {
  const { visible, record } = environment(1, 'keep')[0]
  for (const n of names) {
    let calls = 0
    const next = learner(n)
    next(visible, (id) => {
      calls++
      assert.equal(id, visible.id)
      return record
    })
    assert.equal(calls, Number('BDG'.includes(n)))
  }
  assert.throws(() => learner('D')(visible, () => [999, 1, 0]))
})
test('paired prefixes, no future outcomes or scorer truth in actions', () => {
  for (let i = 1; i <= 40; i++) {
    const env = environment(i, 'keep'),
      other = environment(i, 'flip')
    assert.deepEqual(env.slice(0, 64), other.slice(0, 64))
    const edited = env.map(({ visible, record, potential }) => ({ visible, record, potential }))
    for (const n of names) {
      const t = simulate(env, n)
      assert.deepEqual(simulate(edited, n), t)
      const changed = structuredClone(edited)
      changed[64].potential = changed[64].potential.map((y) => 1 - y)
      assert.deepEqual(simulate(changed, n)[64].slice(0, 2), t[64].slice(0, 2))
    }
  }
})
test('shadow reports no own reward and uses only the fixed A feed; frozen, paused and cost identities', () => {
  const env = environment(13, 'null'),
    a = simulate(env, 'A')
  for (const n of names)
    for (const feed of [null, a]) {
      const t = simulate(env, n, feed)
      const s = count(env, t, n, !!feed)
      assert.equal(s.correct + s.wrong + s.rest, 128)
      assert.equal(s.stale + s.abandon, s.wrong)
      assert.equal(s.rejectGood + s.trustBad, s.wrong)
      assert.equal(s.reads, 'BDG'.includes(n) ? 128 : 0)
      if (feed) assert.equal(s.success, null)
      for (const [i, [before, action, k, y, after]] of t.entries()) {
        assert.equal(k, feed ? feed[i][1] : action)
        assert.equal(y, k === null ? null : env[i].potential[k])
        if (k === null || 'AB'.includes(n)) assert.deepEqual(before, after)
      }
    }
})
