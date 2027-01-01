import test from 'node:test'
import assert from 'node:assert/strict'
import { createHome, householdEvents } from '../src/nursery.mjs'
import { run, rules, observe, metrics, decide } from '../src/revision.mjs'
test('reference update matches ordinary home receipts, missing is not failure', () => {
  const s = createHome({ mode: 'solo' })
  const state = { p: [0.5, 0.5], recent: [[], []] }
  for (const [i, v] of [1, 1, null, 1, 0, 0, 0, 1, 0, 1].entries()) {
    const row = householdEvents.settle(
      s,
      { context: 'clear', intent: { agent: 'nova', action: 'walk', room: 'lounge', id: i } },
      v === null ? 'skipped' : v ? 'success' : 'failure',
      'fixture',
    )
    observe(state, 'original', 0, v)
    assert.equal(row.after, state.p[0])
  }
  assert.equal(decide([0.5, 0.5], 0.7, 0.2), null)
  assert.equal(decide([0.5, 0.5], 0.1, 0.2), 0)
})
test('paired tapes, blind boundary, mirror and reset invariants across every seed', () => {
  for (let i = 1; i <= 16; i++) {
    const spec = { seed: i * 104729, mirror: 0, sampling: 'paired', world: 'ABA', rule: 'original' }
    const tape = run(spec)
    const receipts = (x) => x.kept.map((r) => r.slice(3, 5))
    for (const rule of rules) {
      const x = run({ ...spec, rule })
      assert.deepEqual(receipts(x), receipts(tape))
      assert.deepEqual(x.kept.slice(0, 16), tape.kept.slice(0, 16))
      assert.equal(x.kept.filter((r) => r[4] !== null).length, 48)
      assert.ok(x.kept.slice(16, 32).every((r) => r[4] === null))
      for (const sampling of ['paired', 'free']) {
        const a = run({ ...spec, rule, sampling })
        const b = run({ ...spec, rule, sampling, world: 'AAA' })
        const m = run({ ...spec, rule, sampling, mirror: 1 })
        assert.deepEqual(a.kept.slice(0, 32), b.kept.slice(0, 32))
        assert.deepEqual(a.kept[32].slice(0, 4), b.kept[32].slice(0, 4))
        assert.deepEqual(a.reset, b.reset)
        assert.equal(a.reset.length, 16)
        assert.deepEqual(a.reset[0].slice(0, 2), [0.5, 0.5])
        for (const [t, r] of a.kept.entries()) {
          assert.equal(r[4], m.kept[t][4])
          assert.equal(r[2] === null ? null : 1 - r[2], m.kept[t][2])
          if (sampling === 'free' && t >= 16) assert.equal(r[2], r[3])
          if (r[3] === null) assert.equal(r[4], null)
        }
      }
    }
  }
})
test('latency requires two successive correct choices; abstention breaks a mistake streak', () => {
  const rows = [1, 1, null, 0, 1, 0, 0].map((c) => [0.5, 0.5, c, c, null, 0.5, 0.5, 0])
  assert.deepEqual(metrics(rows), {
    correct: 3,
    wrong: 3,
    rest: 1,
    longest: 2,
    delay: 5,
    cost: 6,
    seen: 0,
    success: 0,
  })
  assert.equal(metrics(rows.slice(0, 5)).delay, 16)
})
