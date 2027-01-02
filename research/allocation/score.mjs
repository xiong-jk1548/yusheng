import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import records from '../../results/allocation/records.json' with { type: 'json' }
import forks from '../../results/allocation/forks.json' with { type: 'json' }
const sum = (a) => a.reduce((x, y) => x + y, 0)
const avg = (a) => sum(a) / a.length
const mean = (a) => Object.fromEntries(Object.keys(a[0]).map((k) => [k, avg(a.map((x) => x[k]))]))
const ids = [...'abcd']
function measure(rows, who) {
  const out = { g: 0, y: 0, c: 0, wait: 0, empty: 0, six: 0, work: 0, op: 0, idleWin: 0 }
  const costs = ids.map(() => 0),
    jobs = costs.slice()
  const focus = who ? [who] : ids
  for (const [, , , y, g, steps] of rows) {
    out.g += g
    out.y += y
    out.c += 16 * y - g
    assert.equal(16 * y - g, sum(steps.map((s) => s[2])))
    const wait = steps.filter((a) => a[1] === 'wait').length
    out.wait += wait
    out.six += +(wait === 6)
    const work = steps.filter((a) => a[3]).length
    out.work += work
    out.empty += +(work === 0)
    for (const [id, , cost, job] of steps) {
      const i = ids.indexOf(id)
      costs[i] += cost
      jobs[i] += +!!job
    }
    for (const id of focus) {
      const mine = steps.filter((a) => a[0] === id)
      if (mine.length) {
        out.op += 1 / focus.length
        if (y && mine.every((a) => a[1] === 'wait')) out.idleWin += 1 / focus.length
      }
    }
  }
  out.own = avg(focus.map((id) => costs[ids.indexOf(id)]))
  out.income = 4 * out.y - out.own
  out.others = out.c - out.own
  for (const k of Object.keys(out)) out[k] /= rows.length
  assert(sum(jobs) && sum(costs))
  out.topJob = Math.max(...jobs) / sum(jobs)
  out.topCost = Math.max(...costs) / sum(costs)
  return out
}
const report = {}
for (const [window, start, end] of [
  ['all', 50, 200],
  ['before', 50, 100],
  ['after', 100, 200],
]) {
  const raw = {},
    summary = {},
    solo = {},
    paired = {}
  const probes = Array(7).fill(0)
  for (const { seed, mode, who, rows } of records) {
    const tail = rows.slice(start, end)
    const r = measure(tail, who)
    const bySeed = (raw[seed] ??= {})
    bySeed[mode + (who ?? '')] = r
    if (mode === 'old')
      for (const row of tail)
        for (const bits of row[6]) for (let j = 0; j < 7; j++) probes[j] += +bits[j]
  }
  const seeds = Object.values(raw)
  for (const s of seeds)
    for (const k of ['private', 'public', 'privateN', 'publicN'])
      s['one' + k] = mean(ids.map((id) => s[k + id]))
  for (const k of Object.keys(seeds[0])) summary[k] = mean(seeds.map((s) => s[k]))
  const tally = (f) => seeds.filter(f).length
  for (const suffix of ['', 'N', 'S']) {
    const p = 'private' + suffix,
      b = 'public' + suffix
    if (suffix !== 'S')
      for (const key of ['one', ...ids]) {
        const x = key === 'one' ? 'one' + p : p + key,
          z = key === 'one' ? 'one' + b : b + key
        solo[key + suffix] = tally(
          (s) => s[x].income > s[z].income && s[x].own < s[z].own && s[x].others > s[z].others,
        )
      }
    paired[p] = {
      loss: summary[b].g - summary[p].g,
      n: tally((s) => s[p].g < s[b].g && s[p].y < s[b].y && s[p].wait > s[b].wait),
    }
  }
  const gap = (s) => s.public.g - s.private.g - s.publicN.g + s.privateN.g
  const amp = { gap: gap(summary), n: tally((s) => gap(s) > 1e-10) }
  const candidate = ['old', 'publicN'].map((k) => ({
    k,
    gain: summary.halfN.g - summary[k].g,
    n: tally((s) => s.halfN.g > s[k].g),
  }))
  report[window] = {
    summary,
    solo,
    paired,
    amp,
    candidate,
    matched: probes.map((v) => v / ((end - start) * 120)),
    raw,
  }
  console.log(window, solo, paired, amp, candidate)
}
const { summary: s, solo, paired, amp, candidate } = report.all
report.gates = {
  shift: solo.one >= 14 && solo.oneN >= 14,
  decline: [paired.private, paired.privateN].every((v) => v.n >= 14 && v.loss >= 0.5),
  amplified: amp.n >= 14 && amp.gap >= 0.5,
  adopt:
    candidate.every((v) => v.n >= 14 && v.gain >= 0.5) &&
    s.halfN.topJob <= s.old.topJob + 0.05 &&
    [report.before, report.after].every((x) => x.summary.halfN.y >= x.summary.old.y - 0.02),
}
report.forks = mean(
  forks.map(({ wait: w, tend: t }) => {
    assert.equal(w[0][0], t[0][0])
    const paid = (r) =>
      sum(
        r
          .slice(0, 6)
          .filter((a) => a[0] === r[0][0])
          .map((a) => a[2]),
      )
    const bloom = t[6][0] - w[6][0]
    return {
      other: +w.slice(1, 6).some((a) => a[0] !== w[0][0] && a[3] === 'tend'),
      bloom,
      g: t[6][1] - w[6][1],
      income: 4 * bloom - paid(t) + paid(w),
    }
  }),
)
console.log(report.gates, report.forks)
const path = new URL('../../results/allocation/summary.json', import.meta.url)
const text = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === text)
