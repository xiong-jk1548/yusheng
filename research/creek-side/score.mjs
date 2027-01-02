import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const armNames = ['base', 'silent', 'silent_credit', 'side_note', 'side_note_dry']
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
  'letters',
  'received',
  'checked',
  'confirmed',
  'messages',
]

function extract(rec, win) {
  const src =
    win === 'end'
      ? rec.end
      : Object.fromEntries(Object.keys(rec.end).map((k) => [k, rec.end[k] - rec.half[k]]))
  const out = {}
  for (const k of metrics) out[k] = src[k]
  return out
}

const records = JSON.parse(readFileSync(new URL('../../results/creek-side/records.json', import.meta.url), 'utf8'))
const byArm = Object.groupBy(records, (r) => r.arm)
const maxAbsWeightByArm = {}
let anyClamped = false
for (const arm of armNames) {
  maxAbsWeightByArm[arm] = Math.max(...byArm[arm].map((r) => r.meta.maxAbsWeight))
  if (byArm[arm].some((r) => r.meta.clamped)) anyClamped = true
}

const report = {
  seeds: [9901, 9920],
  n: 20,
  steps: 4800,
  arms: armNames,
  maxAbsWeightByArm,
  anyClamped,
  windows: {},
}

const contrastSpecs = [
  ['side_note', 'silent_credit', 'blooms'],
  ['side_note', 'silent_credit', 'opened'],
  ['side_note', 'silent_credit', 'used'],
  ['side_note', 'silent_credit', 'other'],
  ['side_note', 'silent_credit', 'found'],
  ['side_note', 'silent_credit', 'empty'],
  ['side_note', 'silent', 'blooms'],
  ['side_note', 'silent', 'opened'],
  ['side_note', 'silent', 'used'],
  ['side_note', 'silent', 'other'],
  ['side_note', 'silent', 'found'],
  ['side_note', 'base', 'blooms'],
  ['side_note', 'base', 'opened'],
  ['side_note', 'base', 'used'],
  ['silent_credit', 'silent', 'blooms'],
  ['silent_credit', 'silent', 'opened'],
  ['silent_credit', 'silent', 'used'],
  ['side_note', 'side_note_dry', 'opened'],
  ['side_note', 'side_note_dry', 'blooms'],
]

for (const win of ['end', 'secondHalf']) {
  const raw = {}
  const summary = {}
  for (const arm of armNames) {
    const list = byArm[arm].slice().sort((a, b) => a.seed - b.seed)
    assert.equal(list.length, 20)
    raw[arm] = list.map((rec, i) => {
      assert.equal(rec.seed, 9901 + i)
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

const c = report.windows.end.contrasts
const s = report.windows.end.summary
const pureSideGain =
  ['found', 'opened', 'used'].some(
    (m) => c[`side_note-silent_credit:${m}`].wins >= 15 && c[`side_note-silent_credit:${m}`].ci95[0] > 0,
  ) && c['side_note-silent_credit:blooms'].ci95[1] >= 0

const beatSilentCount = ['opened', 'used', 'blooms'].filter(
  (m) => s.side_note[m].mean > s.silent[m].mean,
).length
const beatSilent =
  beatSilentCount >= 2 &&
  ['used', 'blooms'].some(
    (m) => c[`side_note-silent:${m}`].wins >= 14 && c[`side_note-silent:${m}`].ci95[0] > 0,
  )

const causalDry =
  c['side_note-side_note_dry:opened'].wins >= 16 && c['side_note-side_note_dry:opened'].ci95[0] > 0

report.gates = {
  pureSideGain,
  beatSilent,
  causalDry,
  pass: pureSideGain && beatSilent && causalDry && !anyClamped,
}

const outUrl = new URL('../../results/creek-side/summary.json', import.meta.url)
const text = JSON.stringify(report, null, 2) + '\n'
if (process.argv[2] === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
else assert.ok(readFileSync(outUrl, 'utf8') === text, 'summary.json replay mismatch')

console.log('creek-side gates:', JSON.stringify(report.gates))
for (const arm of armNames) {
  const m = s[arm]
  console.log(
    `  ${arm.padEnd(14)} blooms=${m.blooms.mean.toFixed(1)} opened=${m.opened.mean.toFixed(1)} used=${m.used.mean.toFixed(1)} other=${m.other.mean.toFixed(1)} found=${m.found.mean.toFixed(1)} empty=${m.empty.mean.toFixed(1)} letters=${m.letters.mean.toFixed(1)} recv=${m.received.mean.toFixed(1)} chk=${m.checked.mean.toFixed(1)} cfm=${m.confirmed.mean.toFixed(1)}`,
  )
}
