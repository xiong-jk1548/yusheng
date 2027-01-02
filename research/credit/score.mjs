import forks from '../../results/credit/forks.json' with { type: 'json' }
import trials from '../../results/credit/trials.json' with { type: 'json' }
import { seal } from './common.mjs'
import assert from 'node:assert/strict'
const mean = (xs, f = (x) => x) => xs.reduce((v, x) => v + f(x), 0) / xs.length
const group = (xs, k) => Object.groupBy(xs, (x) => x[k])
const effect = (k, i) => mean(forks, (r) => r.t.row[i] - r[k].row[i])
const summary = {
  paired: {
    direct: effect('direct', 6),
    total: effect('wait', 6),
    directBloom: effect('direct', 5),
    totalBloom: effect('wait', 5),
    replaced: forks.filter((f) => f.wait.jobs.includes('tend')).length,
    wins: Object.values(group(forks, 'seed')).filter(
      (a) => mean(a, (f) => f.wait.row[6] - f.direct.row[6]) > 0,
    ).length,
  },
}
function stats(xs) {
  return {
    net: mean(xs, (x) => x[6]),
    cost: mean(xs, (x) => x[4]),
    bloom: mean(xs, (x) => x[5]),
    wait: mean(xs, (x) => x[3].filter((a) => a.endsWith(':wait')).length),
  }
}
for (const [world, rs] of Object.entries(group(trials, 'change'))) {
  const blocks = group(rs, 'variant')
  const s = (summary[world] = {})
  for (const [k, rows] of Object.entries(blocks)) {
    const tail = rows.flatMap((r) => r.rounds.slice(50))
    const out = (s[k] = {
      ...stats(tail),
      before: stats(rows.flatMap((r) => r.rounds.slice(50, 100))),
      after: stats(rows.flatMap((r) => r.rounds.slice(100))),
      switched: rows.filter((r, i) => r.probe.action !== blocks.table[i].probe.action).length,
      scoreShift: mean(rows, (r) => {
        const b = blocks.table.find((a) => a.seed === r.seed)
        assert.deepEqual(r.probe.choices, b.probe.choices)
        return mean(r.probe.scores.map((v, i) => Math.abs(v - b.probe.scores[i])))
      }),
    })
    for (const base of ['table', 'half', 'early']) {
      const d = rows.map((r, i) => {
        const b = blocks[base][i]
        assert.equal(r.seed, b.seed)
        return r.rounds.slice(50).reduce((v, a, j) => v + a[6] - b.rounds[j + 50][6], 0)
      })
      out[base] = { wins: d.filter((v) => v > 0).length, delta: mean(d) / 150 }
    }
    console.log(
      world,
      k,
      ...[
        out.net,
        out.cost,
        out.bloom,
        out.wait,
        out.before.bloom,
        out.after.bloom,
        out.switched,
        out.scoreShift,
        out.table.wins,
        out.half.wins,
        out.early.wins,
      ].map((v) => +v.toFixed(4)),
    )
  }
}
console.log(summary.paired)
seal('summary', [summary])
