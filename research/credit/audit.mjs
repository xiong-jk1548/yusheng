import assert from 'node:assert/strict'
import { world, cycle, seal } from './common.mjs'
import original from '../../results/mapping/garden.json' with { type: 'json' }
import { predict, train } from './shadow.mjs'
const rows = []
for (const { seed, predictor, rounds } of original) {
  const w = world(seed, predictor),
    counts = {},
    exact = {},
    states = new Set(),
    arms = {},
    scores = {}
  let cold = 0,
    sparse = 0
  for (const prior of rounds) {
    const old = Object.fromEntries(
      Object.entries(w.brain.agents).map(([k, a]) => [
        k,
        {
          cells: Object.fromEntries(
            Object.entries(a.garden?.cells ?? {}).map(([id, c]) => [id, c.value]),
          ),
          general: { ...a.garden?.general },
        },
      ]),
    )
    const actual = cycle(w)
    assert.deepEqual(actual, prior)
    const y = actual[5]
    for (const { id, context: c, action: m, cost } of w.garden.steps) {
      const key = id + '.' + m,
        arm = (arms[key] ??= { n: 0, s: 0 })
      states.add(id + '.' + c)
      counts[m] = (counts[m] ?? 0) + 1
      exact[key + '.' + c] = (exact[key + '.' + c] ?? 0) + 1
      cold += +(arm.n === 0)
      sparse += +(arm.n <= 2)
      const v = old[id].cells[c + '.' + m],
        g = old[id].general[c.slice(0, 7) + '.' + m] ?? 0
      const table = Math.min(
        1,
        Math.max(0, (v === undefined ? g : 0.65 * v + 0.35 * g) + 0.45 + 0.06 * cost),
      )
      for (const [model, p] of Object.entries({
        table,
        rate: (1 + arm.s) / (2 + arm.n),
        linear: predict(arm, 'linear', c),
        pairs: predict(arm, 'pairs', c),
      })) {
        const metric = (scores[model] ??= { loss: 0, bins: Array.from({ length: 10 }, () => [0, 0, 0]) })
        metric.loss += (p - y) ** 2
        const bin = metric.bins[Math.min(9, Math.floor(10 * p))]
        bin[0]++
        bin[1] += p
        bin[2] += y
      }
    }
    for (const { id, context, action } of w.garden.steps) {
      const arm = arms[id + '.' + action]
      arm.n++
      arm.s += y
      for (const mode of ['pairs', 'linear']) train(arm, mode, context, y)
    }
  }
  rows.push({
    seed,
    predictor,
    states: states.size,
    first: Object.keys(exact).length,
    cold,
    sparse,
    counts,
    scores,
  })
}
seal('audit', rows)
for (const k of ['table', 'linear', 'pairs']) {
  const xs = rows.filter((r) => r.predictor === k),
    sum = (f) => xs.reduce((s, x) => s + f(x), 0)
  console.log(
    k,
    ...['states', 'first', 'cold', 'sparse'].map((f) => sum((x) => x[f])),
    sum((x) => x.counts.wait),
  )
  for (const m of Object.keys(xs[0].scores)) {
    const a = (f) => sum((x) => f(x.scores[m])) / 24000
    console.log(
      m,
      a((s) => s.loss),
      a((s) => s.bins.reduce((v, [, p, y]) => v + Math.abs(p - y), 0)),
    )
  }
}
