import data from '../../results/rank/social.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const sum = (a) => a.reduce((s, x) => s + x, 0)
const share = (a) => (sum(a) ? Math.max(...a) / sum(a) : null)
function count(rows) {
  const stats = {
    bloom: 0,
    net: 0,
    wait: 0,
    work: 0,
    empty: 0,
    allWait: 0,
    opportunities: 0,
    idleWin: 0,
    ask: 0,
  }
  const cost = [0, 0, 0, 0],
    jobs = cost.slice()
  for (const [, , , y, g, steps] of rows) {
    stats.net += g
    stats.bloom += y
    const work = steps.filter((s) => s[3]).length
    const wait = steps.filter((s) => s[1] === 'wait').length
    stats.work += work
    stats.wait += wait
    stats.empty += +(work === 0)
    stats.allWait += +(wait === 6)
    assert.equal(g, 16 * y - sum(steps.map((s) => s[2])))
    for (const [i, id] of [...'abcd'].entries()) {
      const acts = steps.filter((s) => s[0] === id)
      if (!acts.length) continue
      stats.opportunities++
      stats.idleWin += +(y && acts.every((s) => s[1] === 'wait'))
      stats.ask += acts.filter((s) => s[1].startsWith('ask-')).length
      cost[i] += sum(acts.map((s) => s[2]))
      jobs[i] += acts.filter((s) => s[3]).length
    }
  }
  const n = rows.length
  return {
    ...Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v / n])),
    costA: cost[0] / n,
    incomeA: (4 * stats.bloom - cost[0]) / n,
    costOthers: sum(cost.slice(1)) / n,
    costShare: share(cost),
    jobShare: share(jobs),
    cost,
    jobs,
  }
}
const output = {}
for (const [name, start, end] of [
  ['all', 50, 200],
  ['before', 50, 100],
  ['after', 100, 200],
]) {
  const records = {},
    summary = {}
  for (const [mode, rs] of Object.entries(Object.groupBy(data, (x) => x.mode))) {
    const a = (records[mode] = rs.map((r, i) => {
      assert.equal(r.seed, 9301 + i)
      return count(r.rows.slice(start, end))
    }))
    const m = (summary[mode] = {})
    for (const k of Object.keys(a[0]))
      if (!Array.isArray(a[0][k])) {
        const xs = a.map((r) => r[k]).filter((v) => v !== null)
        m[k] = sum(xs) / xs.length
      }
    console.log(name, mode, ...Object.values(m).map((v) => +v.toFixed(4)))
  }
  const transfer = records.solo.filter((r, i) => {
    const b = records.old[i]
    return r.costA < b.costA && r.incomeA > b.incomeA && r.costOthers > b.costOthers
  }).length
  const decline = records.private.filter((r, i) => {
    const b = records.public[i]
    return r.wait > b.wait && r.bloom < b.bloom && r.net < b.net
  }).length
  const loss = summary.public.net - summary.private.net
  output[name] = {
    summary,
    records,
    transfer,
    decline,
    loss,
    shift: transfer >= 14,
    collapse: decline >= 14 && loss >= 0.5,
  }
  console.log({ transfer, decline, loss })
}
const path = new URL('../../results/rank/accounts.json', import.meta.url)
const text = JSON.stringify(output, null, 2) + '\n'
if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === text)
