import { experiment, groups, heldSeeds, visible, policies } from './meta.mjs'
import { histories } from './lives.mjs'
import { hash } from './review-study.mjs'
const sum = (a, key) => a.reduce((s, v) => s + v[key], 0)
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
const rounded = (n) => Number(n.toFixed(5))
const fields = [
  'hits',
  'total',
  'checks',
  'credits',
  'seconds',
  'calls',
  'tokens',
  'utility',
  'lottery',
  'reserved',
  'helped',
  'harmed',
  'stableLoss',
  'stableCost',
  'changes',
  'corrected',
]
function aggregate(data, group) {
  const arms = data.map((r) => r.arms[group])
  const ms = arms.map((a) => a.metrics)
  const totals = Object.fromEntries(fields.map((k) => [k, sum(ms, k)]))
  const spent = arms.map((a) => a.cost)
  const cost = Object.fromEntries(
    ['calls', 'tokens', 'seconds', 'credits'].map((k) => [k, sum(spent, k)]),
  )
  const outcomes = {}
  for (const a of arms) outcomes[a.outcome] = (outcomes[a.outcome] ?? 0) + 1
  const byScene = Object.fromEntries(
    Object.keys(ms[0].byScene).map((k) => [
      k,
      Object.fromEntries(
        ['hits', 'total', 'checks'].map((f) => [
          f,
          sum(
            ms.map((m) => m.byScene[k]),
            f,
          ),
        ]),
      ),
    ]),
  )
  return {
    ...totals,
    byScene,
    cost,
    outcomes,
    delay: rounded(mean(ms.map((m) => m.delay))),
    per100: rounded((100 * totals.utility) / totals.total),
    belowLegacy: data.filter((r) => r.arms[group].metrics.utility < r.arms.legacy.metrics.utility)
      .length,
    belowFeedback: data.filter((r) => r.arms[group].metrics.utility < r.arms.feedback.metrics.utility)
      .length,
  }
}
export function evaluateStudy(seeds = heldSeeds, save = () => {}) {
  const rows = []
  for (const seed of seeds)
    for (const history of histories) {
      const { raw, summary } = experiment(seed, history)
      save(raw)
      rows.push(summary)
    }
  const totals = (rs) => Object.fromEntries(groups.map((k) => [k, aggregate(rs, k)]))
  const byHistory = Object.fromEntries(
    histories.map((h) => [h, totals(rows.filter((r) => r.history === h))]),
  )
  const score = (r, k) => (r.arms[k].metrics.utility * 100) / r.arms[k].metrics.total
  const paired = seeds.map((seed) => {
    const batch = rows.filter((r) => r.seed === seed)
    return {
      seed,
      ...Object.fromEntries(
        ['feedback', 'selected', 'direct', 'legacy'].map((k) => [
          k,
          rounded(mean(batch.map((r) => score(r, 'meta') - score(r, k)))),
        ]),
      ),
    }
  })
  const totalsAll = totals(rows)
  const difference = rounded(
    (100 * (totalsAll.meta.utility - totalsAll.feedback.utility)) / totalsAll.meta.total,
  )
  const wins = paired.filter((r) => r.feedback > 0).length
  const formal = seeds.length === heldSeeds.length && seeds.every((s, i) => s === heldSeeds[i])
  const cases = rows.map(({ seed, history, traceHash, arms }) => ({
    seed,
    history,
    traceHash,
    proposal: arms.meta.proposal,
    outcome: arms.meta.outcome,
    delta: arms.meta.metrics.utility - arms.feedback.metrics.utility,
    directDelta: arms.direct.metrics.utility - arms.feedback.metrics.utility,
  }))
  return {
    protocol: '2.2',
    formal,
    seeds,
    cases,
    paired,
    totals: totalsAll,
    byHistory,
    primary: {
      difference,
      wins,
      ties: paired.filter((p) => p.feedback === 0).length,
      supported: formal ? difference > 0 && wins >= 8 : null,
    },
  }
}

// A drill-down is regenerated from synthetic data only. Verify its fingerprint
// against the recorded report before showing it as a replay.
export function trace(report, seed, history) {
  const expected = report.cases.find((c) => c.seed === seed && c.history === history)
  if (!expected) throw Error('未知场次')
  const { raw, summary } = experiment(seed, history)
  if (hash(raw) !== expected.traceHash) throw Error('记录与当前实现不一致')
  const { ledger, arms } = raw
  const main = arms.meta
  const receipts = visible(ledger[main.discovery].runs).filter((r) => r.check || r.origin === 'reserved')
  const validation = main.validation.map((v) => ({
    ...v,
    baseMetrics: ledger[v.base].metrics,
    candidateMetrics: ledger[v.candidate].metrics,
  }))
  const tests = ledger[main.test].runs.map((e, i) => {
    const feedback = ledger[arms.feedback.test].runs[i],
      direct = ledger[arms.direct.test].runs[i]
    const rows = e.rows.map((r, j) => {
      const simplify = ({ choice, reading, source, threshold, score, prior }) => ({
        choice,
        reading,
        source,
        threshold,
        score,
        prior,
      })
      return {
        round: r.round,
        cue: r.cue,
        claim: r.claim,
        truth: r.truth,
        meta: simplify(r),
        feedback: simplify(feedback.rows[j]),
        direct: simplify(direct.rows[j]),
      }
    })
    return { episode: i, scene: e.scene, rows }
  })
  return { ...summary, receipts, validation, tests, policy: policies[main.proposal] }
}
