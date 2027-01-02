// Independent reductions from sealed outputs only. No policy imports.
import forks from '../../results/credit/forks.json' with { type: 'json' }
import trials from '../../results/credit/trials.json' with { type: 'json' }
import audit from '../../results/credit/audit.json' with { type: 'json' }
import summaries from '../../results/credit/summary.json' with { type: 'json' }
import assert from 'node:assert/strict'
const s = summaries[0]
const count = (f) => forks.filter(f).length
assert.equal(forks.length, 200)
console.log(
  'different resident completes',
  count((f) => f.wait.jobs.some((j, i) => j === 'tend' && f.wait.row[3][i][0] !== f.t.row[3][0][0])),
)
console.log(
  'total positive / negative',
  count((f) => f.t.row[6] > f.wait.row[6]),
  count((f) => f.t.row[6] < f.wait.row[6]),
)
console.log('fixed suffix overstatement', s.paired.direct - s.paired.total >= 1 && s.paired.wins >= 14)
for (const [k, rows] of Object.entries(Object.groupBy(audit, (a) => a.predictor))) {
  assert.equal(rows.length, 20)
  console.log(
    k,
    'table lower Brier vs pairs',
    rows.filter((r) => r.scores.table.loss < r.scores.pairs.loss).length,
  )
  for (const r of rows) {
    assert.equal(
      Object.values(r.counts).reduce((x, y) => x + y),
      1200,
    )
    for (const score of Object.values(r.scores))
      assert.equal(
        score.bins.reduce((a, b) => a + b[0], 0),
        1200,
      )
  }
}
assert.equal(trials.length, 360)
for (const r of trials) {
  assert.equal(r.rounds.length, 200)
  for (const row of r.rounds) assert.equal(row[6], 16 * row[5] - row[4])
}
const worlds = [s.true, s.false]
const wins = (x, b) => x[b].wins >= 14 && x[b].delta >= 0.5
const test = (k, b) => worlds.every((w) => wins(w[k], b))
console.log(
  'temporal',
  test('late', 'half') && test('late', 'early'),
  'quarter',
  test('quarter', 'half'),
  'mask',
  test('mask', 'half'),
)
const adoptable = ['half', 'quarter', 'mask', 'late', 'early'].filter(
  (k) =>
    test(k, 'table') &&
    test(k, 'half') &&
    worlds.every((w) => ['before', 'after'].every((t) => w[k][t].bloom >= w.table[t].bloom - 0.02)),
)
console.log('eligible', adoptable)
