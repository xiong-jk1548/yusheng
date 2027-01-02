import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const armNames = ['base', 'frozen', 'silent', 'creditOnly', 'socialOnly', 'combined', 'combined_dry']

const T95_DF19 = 2.093
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

function comb(n, k) {
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - i + 1)) / i
  return r
}

function binomTwoSided(k, n) {
  if (n === 0) return 1
  const m = Math.max(k, n - k)
  let p = 0
  for (let i = m; i <= n; i++) p += comb(n, i) * Math.pow(0.5, n)
  return Math.min(1, 2 * p)
}

function pairedStats(xs) {
  const n = xs.length
  assert.equal(n, 20)
  const mean = avg(xs)
  const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)
  const sd = Math.sqrt(variance)
  const se = sd / Math.sqrt(n)
  const t = se > 0 ? mean / se : mean === 0 ? 0 : Math.sign(mean) * Infinity
  const wins = xs.filter((x) => x > 1e-9).length
  const losses = xs.filter((x) => x < -1e-9).length
  const ties = n - wins - losses
  const signP = binomTwoSided(Math.max(wins, losses), wins + losses)
  return {
    mean,
    sd,
    se,
    ci95: [mean - T95_DF19 * se, mean + T95_DF19 * se],
    t,
    wins,
    losses,
    ties,
    signP,
    min: Math.min(...xs),
    max: Math.max(...xs),
  }
}

const metrics = [
  'blooms',
  'opened',
  'laid',
  'used',
  'other',
  'refill',
  'clear',
  'found',
  'empty',
  'rest',
  'spent',
  'asked',
  'expired',
  'expiredRate',
  'joint',
  'traded',
  'letters',
  'received',
  'checked',
  'confirmed',
  'refused',
]

function extract(rec, win) {
  const src = win === 'end' ? rec.end : Object.fromEntries(Object.keys(rec.end).map((k) => [k, rec.end[k] - rec.half[k]]))
  const out = {}
  for (const k of metrics) {
    if (k === 'expiredRate') out[k] = src.asked > 0 ? (100 * src.expired) / src.asked : 0
    else out[k] = src[k]
  }
  return out
}

const records = JSON.parse(readFileSync(new URL('../../results/creek-td/records.json', import.meta.url), 'utf8'))
const byArm = Object.groupBy(records, (r) => r.arm)
const maxAbsWeightByArm = {}
let anyClamped = false
for (const arm of armNames) {
  maxAbsWeightByArm[arm] = Math.max(...byArm[arm].map((r) => r.meta.maxAbsWeight))
  if (byArm[arm].some((r) => r.meta.clamped)) anyClamped = true
}

const report = {
  seeds: [9801, 9820],
  n: 20,
  steps: 4800,
  arms: armNames,
  maxAbsWeightByArm,
  anyClamped,
  windows: {},
}

const contrastSpecs = [
  ['combined', 'frozen', 'blooms'],
  ['creditOnly', 'frozen', 'blooms'],
  ['combined', 'frozen', 'opened'],
  ['creditOnly', 'frozen', 'opened'],
  ['combined', 'base', 'blooms'],
  ['combined', 'base', 'used'],
  ['combined', 'base', 'opened'],
  ['combined', 'base', 'expiredRate'],
  ['combined', 'combined_dry', 'opened'],
  ['combined', 'combined_dry', 'blooms'],
  ['combined', 'silent', 'blooms'],
  ['combined', 'silent', 'other'],
  ['combined', 'silent', 'opened'],
  ['socialOnly', 'base', 'expiredRate'],
  ['socialOnly', 'base', 'opened'],
  ['creditOnly', 'base', 'opened'],
]

for (const win of ['end', 'secondHalf']) {
  const raw = {}
  const summary = {}
  for (const arm of armNames) {
    const list = byArm[arm].slice().sort((a, b) => a.seed - b.seed)
    assert.equal(list.length, 20)
    raw[arm] = list.map((rec, i) => {
      assert.equal(rec.seed, 9801 + i)
      return extract(rec, win)
    })
    summary[arm] = {}
    for (const k of metrics) {
      const vals = raw[arm].map((r) => r[k])
      const mean = avg(vals)
      const sd = Math.sqrt(vals.reduce((s, x) => s + (x - mean) ** 2, 0) / (vals.length - 1))
      summary[arm][k] = { mean, sd }
    }
  }
  const contrasts = {}
  for (const [a, b, m] of contrastSpecs) {
    contrasts[`${a}-${b}:${m}`] = pairedStats(raw[a].map((row, i) => row[m] - raw[b][i][m]))
  }
  report.windows[win] = { summary, contrasts, raw }
}

const cEnd = report.windows.end.contrasts
const sEnd = report.windows.end.summary
const beatFrozen =
  cEnd['combined-frozen:blooms'].mean > 0 &&
  cEnd['combined-frozen:blooms'].wins >= 15 &&
  cEnd['combined-frozen:blooms'].ci95[0] > 0 &&
  cEnd['creditOnly-frozen:blooms'].mean > 0 &&
  cEnd['creditOnly-frozen:blooms'].wins >= 15 &&
  cEnd['creditOnly-frozen:blooms'].ci95[0] > 0 &&
  sEnd.combined.opened.mean >= sEnd.frozen.opened.mean * 0.9

const expireDrop =
  cEnd['combined-base:expiredRate'].ci95[1] < 0 && sEnd.combined.expiredRate.mean < 30

const beatBase =
  cEnd['combined-base:blooms'].wins >= 15 &&
  cEnd['combined-base:blooms'].ci95[0] > 0 &&
  cEnd['combined-base:used'].wins >= 15 &&
  cEnd['combined-base:used'].ci95[0] > 0

const causalDry =
  cEnd['combined-combined_dry:opened'].wins >= 16 &&
  cEnd['combined-combined_dry:opened'].ci95[0] > 0

report.gates = {
  beatFrozen,
  expireDrop,
  beatBase,
  causalDry,
  pass: beatFrozen && expireDrop && beatBase && causalDry && !anyClamped,
}

const outUrl = new URL('../../results/creek-td/summary.json', import.meta.url)
const text = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2] === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
else assert.ok(readFileSync(outUrl, 'utf8') === text, 'summary.json replay mismatch')

console.log('creek-td gates:', JSON.stringify(report.gates))
for (const arm of armNames) {
  const m = sEnd[arm]
  console.log(
    `  ${arm.padEnd(13)} blooms=${m.blooms.mean.toFixed(1)} opened=${m.opened.mean.toFixed(1)} used=${m.used.mean.toFixed(1)} other=${m.other.mean.toFixed(1)} refill=${m.refill.mean.toFixed(1)} clear=${m.clear.mean.toFixed(1)} rest=${m.rest.mean.toFixed(1)} asked=${m.asked.mean.toFixed(1)} exp%=${m.expiredRate.mean.toFixed(1)}% refused=${m.refused.mean.toFixed(1)} joint=${m.joint.mean.toFixed(1)} traded=${m.traded.mean.toFixed(1)}`,
  )
}
