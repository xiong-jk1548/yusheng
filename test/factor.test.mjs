import test from 'node:test'
import assert from 'node:assert/strict'
import { learner, target, pick, modes } from '../research/factor/model.mjs'
import { world, cycle } from '../research/credit/common.mjs'
import records from '../results/factor/records.json' with { type: 'json' }
import report from '../results/factor/summary.json' with { type: 'json' }
test('targets isolate intercept, attribution, scope and coefficient', () => {
  assert.deepEqual(
    [...'OBDEGI'].map((k) => Number(target(k, 1, 2, 3, 8).toFixed(12))),
    [0.43, 0.88, 0.82, 0.8125, 0.5, 0.25],
  )
})
test('full linear has five active terms and table backs off only to matching broad key', () => {
  const t = learner('TO'),
    l = learner('LO'),
    x = 'pot-2-0-heat-free'
  for (const a of [t, l]) a.update(x, 'wait', 1, 1)
  assert(Math.abs(t.predict(x, 'wait') - 0.238) < 1e-10)
  assert.equal(t.predict('pot-2-0-late-water', 'wait'), 0.16)
  assert.equal(t.predict('pot-2-1-heat-free', 'wait'), 0)
  assert(Math.abs(l.predict(x, 'wait') - 0.18) < 1e-10)
  assert(Math.abs(l.predict('pot-2-1-heat-water', 'wait') - 0.108) < 1e-10)
  assert.deepEqual(pick(l, { choices: ['wait', 'help'], context: x }, 0.03, 0.1).scores, [0.18, 0.03])
})
test('original simulator control and matched exploration prefix across every seed', () => {
  const seeds = Object.groupBy(records, (r) => r.seed)
  assert.equal(Object.keys(seeds).length, 20)
  for (const [key, rs] of Object.entries(seeds)) {
    const w = world(+key, 'table')
    assert.deepEqual(
      rs.map((r) => r.mode),
      modes,
    )
    for (const r of rs) assert.deepEqual(r.rows.slice(0, 50), rs[0].rows.slice(0, 50))
    for (const [sky, soil, delta, y, g, steps] of rs[0].rows) {
      assert.deepEqual(cycle(w), [
        sky,
        soil,
        delta,
        steps.map((s) => s[0] + ':' + s[1]),
        16 * y - g,
        y,
        g,
      ])
    }
  }
})
test('paired gains close on both paths; individual net sums to group', () => {
  for (const { summary: s, effects: e, raw } of [report.all, report.first, report.second]) {
    for (const a of Object.values(raw))
      for (const r of a)
        assert(Math.abs(Object.values(r.people).reduce((v, p) => v + p.income, 0) - r.group.net) < 1e-9)
    const d = s.TO.net - s.LG.net
    assert(Math.abs(d - e.O.delta - e.LOG.delta) < 1e-9)
    assert(Math.abs(d - e.TOG.delta - e.G.delta) < 1e-9)
  }
})
