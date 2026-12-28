// Post hoc evaluation only. Never imported by any controller or study.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { hash } from './src/review-study.mjs'
import report from './results/meta.json' with { type: 'json' }
import extra from './results/escape.json' with { type: 'json' }
const root = process.argv[2] ?? '.lab'
function load(dir, key, expected) {
  const raw = JSON.parse(gunzipSync(readFileSync(join(root, dir, key + '.json.gz'))))
  if (hash(raw) !== expected) throw Error('原始记录不一致 ' + key)
  return raw
}
const diagnosis = []
for (const c of report.cases) {
  const raw = load('meta', c.seed + '-' + c.history, c.traceHash)
  diagnosis.push(...raw.ledger[raw.arms.meta.discovery].runs.flatMap((e) => e.rows))
}
function counts(rows) {
  const n = (fn) => rows.filter(fn).length
  return {
    rows: rows.length,
    reportCount: n((r) => r.claim),
    accurateReports: n((r) => r.claim === r.truth),
    reportMatches: n((r) => r.claim && r.claim === r.reading),
    disagree: n((r) => r.prior !== r.reading),
    actualMisses: n((r) => r.prior !== r.truth),
    confirmedDisagreement: n((r) => r.prior !== r.reading && r.prior !== r.truth),
  }
}
const samples = {
  policy: counts(diagnosis.filter((r) => r.source === 'policy')),
  lottery: counts(diagnosis.filter((r) => r.source === 'lottery')),
  wouldSkip: counts(diagnosis.filter((r) => r.source === 'lottery' && !r.want)),
}
const byScene = Object.fromEntries(
  Object.entries(report.totals.meta.byScene).map(([scene, m]) => {
    const base = report.totals.feedback.byScene[scene]
    const hits = m.hits - base.hits,
      checks = m.checks - base.checks
    return [scene, { hits, checks, net: hits - 0.25 * checks }]
  }),
)
const bidirectional = extra.cells.map(({ history, direction, cases }) => {
  const seedRows = cases.map(({ seed, traceHash }) => {
    const { arms, ledger } = load('escape', [seed, history, direction].join('-'), traceHash)
    const purchased = ledger.audit.runs.flatMap((e) => e.rows).filter((r) => r.check)
    const counts = Object.fromEntries(
      ['policy', 'lottery'].map((source) => {
        const s = purchased.filter((r) => r.source === source)
        return [source, [s.filter((r) => r.claim === r.reading).length, s.length]]
      }),
    )
    const zero = Object.entries(arms)
      .filter(([, a]) => a.voluntary === 0)
      .map(([g]) => g)
    return { seed, zero, counts, db: arms.D.metrics.utility - arms.B.metrics.utility }
  })
  const total = (k) => [0, 1].map((i) => seedRows.reduce((s, r) => s + r.counts[k][i], 0))
  return {
    history,
    direction,
    policy: total('policy'),
    lottery: total('lottery'),
    zeroPolicyAfterChange: seedRows
      .filter((r) => r.zero.includes('A'))
      .map(({ seed, zero }) => ({ seed, zero })),
    dBeatsB: seedRows.filter((r) => r.db > 0).length,
  }
})
console.log(JSON.stringify({ samples, byScene, bidirectional }, null, 2))
