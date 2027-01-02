import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../results/allocation/records.json' with { type: 'json' }
import forks from '../results/allocation/forks.json' with { type: 'json' }
import summary from '../results/allocation/summary.json' with { type: 'json' }
import { world, cycle } from '../research/credit/common.mjs'
test('rotation complete, cost identities, common exposure and exogenous tape', () => {
  const groups = Object.groupBy(data, (r) => r.seed)
  assert.equal(Object.keys(groups).length, 20)
  for (const rows of Object.values(groups)) {
    assert.equal(rows.length, 24)
    for (const name of ['private', 'public', 'privateN', 'publicN'])
      assert.deepEqual(
        rows.filter((r) => r.mode === name).map((x) => x.who),
        [null, 'a', 'b', 'c', 'd'],
      )
    const base = rows.find((r) => r.mode === 'old')
    for (const { rows: events } of rows) {
      assert.equal(events.length, 200)
      events.forEach((r, i) => {
        const k = i < 50 ? 6 : 3
        assert.deepEqual(r.slice(0, k), base.rows[i].slice(0, k))
        assert.equal(r[5].length, 6)
        assert.equal(r[4], 16 * r[3] - r[5].reduce((s, x) => s + x[2], 0))
      })
    }
  }
})
test('untouched host reproduces old arm and no fork writes back', () => {
  assert.equal(forks.length, 300)
  for (const { seed, rows } of data.filter((r) => r.mode === 'old')) {
    const w = world(seed, 'table')
    for (const [weather, soil, d, y, g, steps] of rows)
      assert.deepEqual(cycle(w), [
        weather,
        soil,
        d,
        steps.map((a) => a[0] + ':' + a[1]),
        16 * y - g,
        y,
        g,
      ])
  }
})
test('individual and team ledgers reconcile after rotating within each seed', () => {
  for (const s of Object.values(summary.all.raw))
    for (const r of Object.values(s)) {
      assert(Math.abs(r.g - (16 * r.y - r.c)) < 1e-8)
      assert(Math.abs(r.income - (4 * r.y - r.own)) < 1e-8)
      assert(Math.abs(r.others + r.own - r.c) < 1e-8)
    }
})
