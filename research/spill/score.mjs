import truth from '../../results/spill/one.json' with { type: 'json' }
import records from '../../results/spill/training.json' with { type: 'json' }
import { names, groups, options, block } from './model.mjs'
import { seal } from './world.mjs'
import assert from 'node:assert/strict'
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length
const mean = (a) => Object.fromEntries(Object.keys(a[0]).map((k) => [k, avg(a.map((v) => v[k]))]))
const best = (q) => q.flatMap((v, i) => (Math.max(...q) - v < 1e-9 ? [i] : []))
const equal = (x, y) => x.join() === y.join()
function values(c, flip) {
  const { q } = truth.find((t) => t.c === c && t.flip === flip)
  assert.deepEqual(Object.keys(q), options(c))
  return Object.values(q)
}
function effect(old, next, q) {
  const a = best(old),
    b = best(next),
    before = avg(a.map((i) => q[i])),
    after = avg(b.map((i) => q[i])),
    gain = after - before
  const same = equal(old, next),
    keep = equal(a, b)
  return {
    before,
    after,
    gain,
    pos: +(gain > 1e-9),
    neg: +(gain < -1e-9),
    zero: +(Math.abs(gain) <= 1e-9),
    benefit: Math.max(0, gain),
    harm: Math.max(0, -gain),
    unchanged: +same,
    rescore: +(!same && keep),
    neutralSwitch: +(!keep && Math.abs(gain) <= 1e-9),
  }
}
const summary = {}
for (const [i, n] of [
  [1, 1],
  [2, 8],
]) {
  const data = (summary[n] = {})
  for (const name of [...names, 'M']) {
    const j = names.indexOf(name === 'M' ? 'L' : name)
    const raw = []
    for (const { seed, c, reads } of records) {
      const g = groups(c)
      const flip = !equal(best(values(c, false)), best(values(c, true)))
      g[flip ? 'reverse' : 'stable'] = [c]
      for (const [group, xs] of Object.entries(g)) {
        const m = mean(
          xs.map((x) => {
            const old = reads[0][j][x],
              next = name === 'M' && block(x) !== block(c) ? old : reads[i][j][x]
            return effect(old, next, values(x, group === 'reverse' || group === 'stable'))
          }),
        )
        raw.push({ seed, group, m })
      }
    }
    const book = (data[name] = {})
    for (const [k, xs] of Object.entries(Object.groupBy(raw, (x) => x.group))) {
      const rows = Object.values(Object.groupBy(xs, (x) => x.seed)).map((rs) => mean(rs.map((r) => r.m)))
      assert.equal(rows.length, 24)
      book[k] = { ...mean(rows), bySeed: rows.map((r) => r.gain) }
    }
    const pooled = (book.other = mean(
      ['seen', 'near', 'far', 'reverse'].map((k) => {
        const { bySeed, ...m } = book[k]
        return m
      }),
    ))
    pooled.bySeed = book.self.bySeed.map((_, j) =>
      avg(['seen', 'near', 'far', 'reverse'].map((k) => book[k].bySeed[j])),
    )
  }
}
summary.gate = {}
for (const k of ['other', 'seen', 'near', 'far', 'reverse']) {
  const a = summary[8].R[k],
    b = summary[8].L[k]
  const wins = a.bySeed.filter((x, i) => x - b.bySeed[i] > 1e-9).length
  summary.gate[k] = { delta: a.gain - b.gain, wins, pass: a.gain - b.gain >= 0.1 && wins >= 16 }
}
seal('summary', [summary])
console.log(summary.gate)
