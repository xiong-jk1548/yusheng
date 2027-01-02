import { fee } from './model.mjs'
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
const mean = (rows) =>
  Object.fromEntries(Object.keys(rows[0]).map((k) => [k, avg(rows.map((r) => r[k]))]))
const best = (q) => q.flatMap((v, i) => (v === Math.max(...q) ? [i] : []))
function order(q, net) {
  let n = 0,
    s = 0
  for (let i = 0; i < q.length; i++)
    for (let j = 0; j < i; j++)
      if (net[i] !== net[j]) {
        n++
        s += (1 + Math.sign((net[i] - net[j]) * (q[i] - q[j]))) / 2
      }
  return { s, n }
}
export function measure({ x, pred, bands }) {
  const outcomes = x.menu.map((_, i) => bands.map((b) => b.runs[i]))
  const net = outcomes.map((a) => a.map(([y, c]) => 16 * y - c))
  const q = net.map(avg),
    left = net.map((a) => avg(a.slice(0, 4))),
    right = net.map((a) => avg(a.slice(4)))
  const t = x.menu.indexOf('tend'),
    w = x.menu.indexOf('wait')
  const estimates = {}
  for (const [k, v] of Object.entries(pred)) {
    const picks = best(v)
    const select = (f) => avg(picks.map(f))
    estimates[k] = {
      net: select((i) => q[i]),
      left: select((i) => left[i]),
      right: select((i) => right[i]),
      gain: select((i) => q[i] - q[w]),
      hit: select((i) => +best(q).includes(i)),
      bloom: select((i) => avg(outcomes[i].map((r) => r[0]))),
      spent: select((i) => avg(outcomes[i].map((r) => r[1]))),
      ask: select((i) => +x.menu[i].startsWith('ask-')),
      nullCost: select((i) => fee(x.menu[i])),
      ...order(v, q),
    }
  }
  return {
    estimates,
    env: {
      overlap: +best(left).some((i) => best(right).includes(i)),
      tend: q[t] - q[w],
      other: avg(
        outcomes[w].map((r) => +r[3].some((job, j) => job === 'tend' && !r[2][j].startsWith('a:'))),
      ),
      ceiling: Math.max(...q),
    },
  }
}
export function summarize(probes) {
  const result = {}
  for (const [phase, rows] of Object.entries(Object.groupBy(probes, (p) => p.phase))) {
    const xs = rows.map((r) => r.cells.map(measure))
    const block = (result[phase] = { env: mean(xs.flat().map((c) => c.env)), models: {} })
    for (const k of Object.keys(xs[0][0].estimates)) {
      const seeds = xs.map((a) => mean(a.map((c) => c.estimates[k])))
      const m = mean(seeds)
      block.models[k] = { ...m, agreement: m.s / m.n, bySeed: seeds.map((s) => s.net) }
    }
    for (const base of ['old', 'mean', 'net', 'host']) {
      const { adv } = block.models,
        ref = block.models[base]
      block[base] = {
        delta: adv.net - ref.net,
        wins: adv.bySeed.filter((v, i) => v > ref.bySeed[i]).length,
      }
    }
  }
  result.qualifies =
    ['stable', 'later'].every((p) => {
      const r = result[p]
      return (
        ['old', 'mean', 'net'].every((k) => r[k].wins >= 14 && r[k].delta >= 0.5) &&
        ['left', 'right'].every((k) => r.models.adv[k] > r.models.old[k])
      )
    }) && result.shock.old.delta >= -0.5
  return result
}
