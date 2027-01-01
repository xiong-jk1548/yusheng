import test from 'node:test'
import assert from 'node:assert/strict'
import { tape, episode, choose, schedule, score } from '../src/probe.mjs'
test('probe pairing, masking, identical clock and mirror across all trials', () => {
  for (let i = 1; i <= 32; i++) {
    const t = tape(i * 130363)
    for (const c of ['reverse', 'stable', 'shock']) {
      const a = episode(t, 0, c),
        b = episode(t, 1, c)
      const { early, late, timed, masked, wait } = a.arms
      for (const [name, rows] of Object.entries(a.arms)) {
        assert.deepEqual(
          rows.map((x) => x.y),
          wait.map((x) => x.y),
        )
        assert.deepEqual(score(rows, a.best), score(b.arms[name], b.best))
        assert.equal(rows.filter((x) => x.paid).length, name === 'wait' ? 0 : 4)
        for (let j = 0; j < 16; j += 4)
          assert.equal(rows.slice(j, j + 4).filter((x) => x.paid).length, name === 'wait' ? 0 : 1)
        for (const r of rows) if (!r.probe) assert.equal(r.initial, r.action)
      }
      const reads = (rows) => rows.flatMap((x) => x.probe ?? [])
      assert.deepEqual(reads(early), reads(late))
      assert.deepEqual(reads(timed), reads(early))
      assert.deepEqual(reads(masked), [])
      assert.deepEqual(
        masked.map((x) => x.paid),
        timed.map((x) => x.paid),
      )
      assert.deepEqual(
        masked.map((x) => ({ ...x, paid: false })),
        wait,
      )
    }
  }
})
test('future and outcome tapes cannot change earlier decisions; probes use independent draws', () => {
  const t = tape(51),
    x = episode(t, 0, 'stable')
  t.execution = t.execution.map(() => [0, 0])
  t.regular[15] = 0
  t.probe[3] = [0, 0]
  const y = episode(t, 0, 'stable')
  const prefix = (r) => r.slice(0, 12).map(({ success, ...rest }) => rest)
  for (const n in x.arms) assert.deepEqual(prefix(x.arms[n]), prefix(y.arms[n]))
  t.regular[0] = 0.99
  t.probe[0] = [0, 0]
  const r = episode(t, 0, 'stable').arms.early[0]
  assert.equal(r.y, 0)
  assert.deepEqual(r.probe, [1, 1])
  assert.deepEqual(r.prior, episode(t, 0, 'stable').arms.wait[0].prior)
})
test('abstention can persist, trigger early or use deadline', () => {
  assert.equal(choose([0.5, 0.59]), null)
  assert.equal(choose([0.6, 0.5]), 0)
  assert.equal(schedule('timed', 1, true, null), true)
  assert.equal(schedule('timed', 1, false, null), false)
  assert.equal(schedule('timed', 1, true, 0), false)
  assert.equal(schedule('timed', 3, true, 0), true)
})
