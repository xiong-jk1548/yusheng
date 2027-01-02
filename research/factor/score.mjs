import assert from 'node:assert/strict'
import records from '../../results/factor/records.json' with { type: 'json' }
import { readFileSync, writeFileSync } from 'node:fs'
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
const mean = (rows) =>
  Object.fromEntries(Object.keys(rows[0]).map((k) => [k, avg(rows.map((r) => r[k]))]))
function stats(rows) {
  const out = { net: 0, bloom: 0, spent: 0, wait: 0, work: 0, ask: 0 }
  const personal = Object.fromEntries(
    [...'abcd'].map((k) => [k, { income: 0, cost: 0, steps: 0, opportunity: 0, work: 0, wait: 0 }]),
  )
  for (const [, , , y, g, steps] of rows) {
    out.net += g
    out.bloom += y
    out.spent += 16 * y - g
    for (const a of Object.values(personal)) a.income += 4 * y
    for (const id of new Set(steps.map((s) => s[0]))) personal[id].opportunity++
    for (const [id, m, c, j] of steps) {
      const a = personal[id]
      a.income -= c
      a.cost += c
      a.steps++
      a.wait += +(m === 'wait')
      a.work += +!!j
      out.wait += +(m === 'wait')
      out.work += +!!j
      out.ask += +m.startsWith('ask-')
    }
  }
  const all = Object.values(personal)
  assert.equal(
    all.reduce((s, r) => s + r.income, 0),
    out.net,
  )
  const scale = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v / rows.length]))
  return {
    group: scale(out),
    people: Object.fromEntries(Object.entries(personal).map(([id, r]) => [id, scale(r)])),
    minIncome: Math.min(...all.map((a) => a.income)) / rows.length,
  }
}
function contrast(xs) {
  const delta = avg(xs),
    pos = xs.filter((x) => x > 1e-9).length,
    neg = xs.filter((x) => x < -1e-9).length
  return { delta, pos, neg, pass: Math.abs(delta) >= 0.5 - 1e-9 && (delta > 0 ? pos : neg) >= 14 }
}
const report = {}
const blocks = Object.groupBy(records, (r) => r.mode)
for (const [key, a, b] of [
  ['all', 50, 200],
  ['first', 50, 100],
  ['second', 100, 200],
]) {
  const summary = {},
    raw = {},
    effects = {}
  for (const [mode, rs] of Object.entries(blocks)) {
    const data = (raw[mode] = rs.map(({ seed, rows }, i) => {
      assert.equal(seed, 9501 + i)
      return stats(rows.slice(a, b))
    }))
    summary[mode] = {
      ...mean(data.map((d) => d.group)),
      person: mean(data.flatMap((d) => Object.values(d.people))),
      min: avg(data.map((d) => d.minIncome)),
    }
  }
  const q = (m, i) => raw[m][i].group.net
  const diff = (x, y) => contrast(raw.TO.map((_, i) => q(x, i) - q(y, i)))
  for (const t of 'OGIBDE') effects[t] = diff('T' + t, 'L' + t)
  for (const pair of ['OG', 'GI', 'OB', 'BD', 'DE', 'EI', 'EG']) {
    const [x, y] = pair
    for (const m of 'TL') effects[m + pair] = diff(m + x, m + y)
    effects['int' + pair] = contrast(
      raw.TO.map((_, i) => q('T' + x, i) - q('L' + x, i) - q('T' + y, i) + q('L' + y, i)),
    )
  }
  report[key] = { summary, raw, effects }
}
report.shadow = {}
for (const k of Object.keys(blocks.TO[0].audit))
  report.shadow[k] = mean(
    blocks.TO.map((x) => {
      const { loss, wait, change, vsFull, n } = x.audit[k]
      assert.equal(n, 900)
      return { mse: loss / n, wait: wait / n, change: change / n, vsFull: vsFull / n }
    }),
  )
const f = report.all.effects
report.adopt =
  f.O.pass &&
  f.O.delta < 0 &&
  [report.first, report.second].every(
    ({ summary: s }) => s.LO.net > s.TO.net && s.LO.bloom >= s.TO.bloom - 0.02,
  )
const path = new URL('../../results/factor/summary.json', import.meta.url)
const text = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === text)
console.log('factor adopt', report.adopt)
