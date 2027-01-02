import assert from 'node:assert/strict'
import test from 'node:test'
import { world, cycle } from '../research/credit/common.mjs'
import { make, names, groups, options, block } from '../research/spill/model.mjs'
import { pick, target } from '../research/factor/model.mjs'
import training from '../results/spill/training.json' with { type: 'json' }
import closed from '../results/spill/home.json' with { type: 'json' }
import summary from '../results/spill/summary.json' with { type: 'json' }
test('reconstruct every probe solely from observed actions and actual receipts', () => {
  assert.equal(training.length, 480)
  for (const { log, reads, c } of training) {
    const agents = names.map(make),
      g = groups(c)
    const seen = new Set(log.slice(0, 24).map((r) => r[0]))
    assert.equal(seen.size, 4)
    for (const x of [c, ...g.near, ...g.far]) assert(!seen.has(x))
    for (const [i, [x, m, y, , row]] of log.entries()) {
      assert.equal(row[3][2].split(':')[1], m)
      assert.equal(y, target('O', row[5], { wait: 0, tend: 2, water: 3, drain: 2 }[m]))
      agents.forEach((a) => a.update(x, m, y, 1))
      if ([23, 24, 31].includes(i)) {
        const r = reads[[23, 24, 31].indexOf(i)]
        agents.forEach((a, j) => {
          for (const probe of Object.values(g).flat()) {
            assert.deepEqual(
              pick(a, { context: probe, choices: options(probe) }, 0, 0).scores.map((v) => v === 0 ? 0 : v),
              r[j][probe],
            )
          }
        })
      }
    }
  }
})
test('partitions preserve direct gain but cannot transmit to disjoint blocks', () => {
  const s = 'pot-2-0-heat-free',
    near = 'pot-2-0-mild-free',
    far = 'pot-1-1-mild-free'
  assert.equal(block(s), block(near))
  assert.notEqual(block(s, true), block(near, true))
  for (const k of ['L', 'R', 'P']) {
    const a = make(k)
    a.update(s, 'wait', 1, 1)
    assert(Math.abs(a.predict(s, 'wait') - 0.18) < 1e-9)
    assert.equal(a.predict(far, 'wait') !== 0, k === 'L')
  }
})
test('positive, negative and unchanged effects partition each class; no benefit inferred from score movement alone', () => {
  for (const i of [1, 8])
    for (const set of Object.values(summary[0][i]))
      for (const r of Object.values(set)) {
        assert(Math.abs(r.pos + r.neg + r.zero - 1) < 1e-9)
        assert(Math.abs(r.benefit - r.harm - r.gain) < 1e-9)
        assert(Math.abs(r.unchanged + r.rescore + r.neutralSwitch - r.zero) < 1e-9)
      }
})
test('closed loop uses fresh matched tapes and unchanged original host decisions', () => {
  assert.equal(closed.length, 80)
  for (const [seed, rs] of Object.entries(Object.groupBy(closed, (x) => x.seed))) {
    assert(+seed >= 9701 && +seed <= 9720)
    const w = world(+seed, 'table')
    for (const r of rs) assert.deepEqual(r.rows.slice(0, 50), rs[0].rows.slice(0, 50))
    for (const [sky, soil, delta, y, g, steps] of rs[0].rows)
      assert.deepEqual(cycle(w), [
        sky,
        soil,
        delta,
        steps.map((a) => a[0] + ':' + a[1]),
        16 * y - g,
        y,
        g,
      ])
  }
})
