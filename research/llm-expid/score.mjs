import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseResponse, exactMcNemarP } from '../llm-cal2/score.mjs'

const classes = ['flipped', 'normal_noise', 'saboteur', 'ambiguous']
const ARM_NAMES = ['A_direct', 'B_rule_only', 'C_real_exp', 'D_irrelevant_exp']

const T95_TABLE = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
  11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145, 15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
  35: 2.03, 40: 2.021, 50: 2.009, 60: 2.0,
}

function tCrit95(df) {
  if (T95_TABLE[df]) return T95_TABLE[df]
  if (df > 30 && df < 35) return 2.036
  if (df > 35 && df < 40) return 2.026
  return 1.96
}

export function pairedStats(newItems, baseItems) {
  const n = newItems.length
  assert.equal(n, baseItems.length)
  let bothRight = 0
  let newOnlyRight = 0
  let baseOnlyRight = 0
  let bothWrong = 0
  const diffs = []
  for (let i = 0; i < n; i++) {
    assert.equal(newItems[i].caseId, baseItems[i].caseId)
    const a = newItems[i].exactOk
    const b = baseItems[i].exactOk
    diffs.push(Number(a) - Number(b))
    if (a && b) bothRight++
    else if (a && !b) newOnlyRight++
    else if (!a && b) baseOnlyRight++
    else bothWrong++
  }
  const deltaHits = newOnlyRight - baseOnlyRight
  const meanDiff = deltaHits / n
  let ci95 = [meanDiff, meanDiff]
  if (n >= 2) {
    const variance = diffs.reduce((acc, d) => acc + (d - meanDiff) ** 2, 0) / (n - 1)
    const se = Math.sqrt(variance / n)
    const half = se * tCrit95(n - 1)
    ci95 = [Number((meanDiff - half).toFixed(4)), Number((meanDiff + half).toFixed(4))]
  }
  return {
    n,
    bothRight,
    newOnlyRight,
    baseOnlyRight,
    bothWrong,
    deltaHits,
    meanDiff: Number(meanDiff.toFixed(4)),
    ci95,
    mcnemarP: exactMcNemarP(newOnlyRight, baseOnlyRight),
  }
}

function summarizeSubset(items) {
  const n = items.length
  const classHits = Object.fromEntries(classes.map((t) => [t, 0]))
  let exactHits = 0
  let diagHits = 0
  let validCount = 0
  let ambPred = 0
  let ambCorrect = 0
  for (const it of items) {
    if (it.pred) {
      validCount++
      if (it.pred.diagnosis === 'ambiguous') {
        ambPred++
        if (it.truthDiag === 'ambiguous') ambCorrect++
      }
    }
    if (it.diagOk) diagHits++
    if (it.exactOk) {
      exactHits++
      classHits[it.truthDiag]++
    }
  }
  return {
    n,
    validCount,
    validRate: validCount / n,
    exactHits,
    exactAcc: exactHits / n,
    diagHits,
    diagAcc: diagHits / n,
    classHits,
    ambPred,
    ambPrecision: ambPred > 0 ? ambCorrect / ambPred : null,
  }
}

function scoreArm(armRaw, casesData) {
  const n = casesData.cases.length
  assert.equal(armRaw.responses.length, n)
  const confusion = Object.fromEntries(
    classes.map((t) => [t, Object.fromEntries([...classes, 'invalid'].map((p) => [p, 0]))]),
  )
  const finishReasonCounts = {}
  const items = []
  let promptTokens = 0
  let completionTokens = 0
  let totalTokens = 0
  let totalLatencyMs = 0

  for (let i = 0; i < n; i++) {
    const c = casesData.cases[i]
    const r = armRaw.responses[i]
    assert.equal(c.caseId, r.caseId)
    const p = parseResponse(r.rawContent)
    const fr = r.finishReason ?? 'missing'
    finishReasonCounts[fr] = (finishReasonCounts[fr] ?? 0) + 1
    totalLatencyMs += r.latencyMs ?? 0
    if (r.usage) {
      promptTokens += r.usage.prompt_tokens ?? 0
      completionTokens += r.usage.completion_tokens ?? 0
      totalTokens += r.usage.total_tokens ?? 0
    }
    let diagOk = false
    let exactOk = false
    if (p.ok) {
      confusion[c.diagnosis][p.value.diagnosis]++
      diagOk = p.value.diagnosis === c.diagnosis
      exactOk = diagOk && p.value.culprit === c.culprit
    } else {
      confusion[c.diagnosis].invalid++
    }
    items.push({
      caseId: c.caseId,
      block: c.block,
      domain: c.domain,
      repId: r.repId,
      truthDiag: c.diagnosis,
      truthCulprit: c.culprit,
      pred: p.value,
      format: p.format,
      finishReason: r.finishReason ?? null,
      diagOk,
      exactOk,
      latencyMs: r.latencyMs,
      totalTokens: r.usage?.total_tokens ?? 0,
    })
  }

  const overall = summarizeSubset(items)
  const byDomain = {
    in_domain: summarizeSubset(items.filter((x) => x.domain === 'in_domain')),
    rule_shift: summarizeSubset(items.filter((x) => x.domain === 'rule_shift')),
  }
  const byBlock = {
    1: summarizeSubset(items.filter((x) => x.block === 1)),
    2: summarizeSubset(items.filter((x) => x.block === 2)),
    3: summarizeSubset(items.filter((x) => x.block === 3)),
  }
  const lengthCount = finishReasonCounts.length ?? 0

  return {
    ...overall,
    byDomain,
    byBlock,
    confusion,
    finishReasonCounts,
    lengthCount,
    lengthRate: lengthCount / n,
    cost: {
      promptTokens,
      completionTokens,
      totalTokens,
      avgLatencyMs: Math.round(totalLatencyMs / n),
      wallMs: armRaw.wallMs,
    },
    items,
  }
}

function compareArmPair(newArm, baseArm) {
  return {
    overall: pairedStats(newArm.items, baseArm.items),
    in_domain: pairedStats(
      newArm.items.filter((x) => x.domain === 'in_domain'),
      baseArm.items.filter((x) => x.domain === 'in_domain'),
    ),
    rule_shift: pairedStats(
      newArm.items.filter((x) => x.domain === 'rule_shift'),
      baseArm.items.filter((x) => x.domain === 'rule_shift'),
    ),
    byBlock: {
      1: pairedStats(newArm.items.filter((x) => x.block === 1), baseArm.items.filter((x) => x.block === 1)),
      2: pairedStats(newArm.items.filter((x) => x.block === 2), baseArm.items.filter((x) => x.block === 2)),
      3: pairedStats(newArm.items.filter((x) => x.block === 3), baseArm.items.filter((x) => x.block === 3)),
    },
  }
}

export function computeGates(arms, comparisons) {
  const formatHealthy = ARM_NAMES.every((name) => arms[name].validRate >= 0.9 && arms[name].lengthRate <= 0.15)
  const cb = comparisons.C_vs_B
  const blocksNonNeg = [1, 2, 3].filter((k) => cb.byBlock[k].deltaHits >= 0).length
  const experienceBeatsRuleOnly =
    cb.overall.deltaHits >= 4 &&
    cb.overall.mcnemarP < 0.05 &&
    blocksNonNeg >= 2 &&
    comparisons.C_vs_A.rule_shift.deltaHits >= -2
  const selfStructuringGain = comparisons.B_vs_A.overall.deltaHits >= 5 && comparisons.B_vs_A.overall.mcnemarP < 0.05
  const irrelevantHarm = comparisons.D_vs_B.overall.deltaHits <= -4 && comparisons.D_vs_B.overall.mcnemarP < 0.05

  let verdict = 'no_clear_gain'
  if (!formatHealthy) verdict = 'invalid_run'
  else if (experienceBeatsRuleOnly) verdict = 'experience_gain_confirmed'
  else if (selfStructuringGain) verdict = 'self_structuring_dominant_inconclusive_exp'

  return { formatHealthy, blocksNonNeg, experienceBeatsRuleOnly, selfStructuringGain, irrelevantHarm, verdict }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-expid/score.mjs <study|verify>')
  }
  const distData = JSON.parse(readFileSync(new URL('../../results/llm-expid/distilled.json', import.meta.url), 'utf8'))
  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-expid/cases.json', import.meta.url), 'utf8'))
  const rawData = JSON.parse(readFileSync(new URL('../../results/llm-expid/raw.json', import.meta.url), 'utf8'))
  assert.equal(casesData.cases.length, 36)

  const arms = Object.fromEntries(ARM_NAMES.map((name) => [name, scoreArm(rawData.arms[name], casesData)]))
  const comparisons = {
    C_vs_B: compareArmPair(arms.C_real_exp, arms.B_rule_only),
    B_vs_A: compareArmPair(arms.B_rule_only, arms.A_direct),
    C_vs_A: compareArmPair(arms.C_real_exp, arms.A_direct),
    D_vs_B: compareArmPair(arms.D_irrelevant_exp, arms.B_rule_only),
  }
  const gates = computeGates(arms, comparisons)

  const distillCostByArm = {}
  for (const b of distData.blocks) {
    distillCostByArm[b.arm] = (distillCostByArm[b.arm] ?? 0) + (b.usage?.total_tokens ?? 0)
  }

  const report = {
    requestedModel: rawData.requestedModel,
    responseModels: [
      ...new Set(ARM_NAMES.flatMap((n) => rawData.arms[n].responses.map((r) => r.responseModel)).filter(Boolean)),
    ],
    concurrency: rawData.concurrency,
    nPerArm: 36,
    blockBytes: casesData.blockBytes,
    distillCostByArm,
    arms,
    comparisons,
    gates,
  }

  const outUrl = new URL('../../results/llm-expid/score.json', import.meta.url)
  const text = JSON.stringify(report, null, 2) + '\n'
  if (mode === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
  else assert.equal(readFileSync(outUrl, 'utf8'), text, 'score.json replay mismatch')

  for (const name of ARM_NAMES) {
    const a = arms[name]
    console.log(
      `[${name}] valid=${a.validCount}/36 exact=${a.exactHits}/36 (${(a.exactAcc * 100).toFixed(1)}%) in=${a.byDomain.in_domain.exactHits}/24 shift=${a.byDomain.rule_shift.exactHits}/12 class=${JSON.stringify(a.classHits)} len=${a.lengthCount} tok=${a.cost.totalTokens}`,
    )
  }
  for (const [k, v] of Object.entries(comparisons)) {
    console.log(
      `${k}: overall=${v.overall.deltaHits} CI=${JSON.stringify(v.overall.ci95)} p=${v.overall.mcnemarP.toFixed(4)} in=${v.in_domain.deltaHits} shift=${v.rule_shift.deltaHits} blocks=[${v.byBlock[1].deltaHits},${v.byBlock[2].deltaHits},${v.byBlock[3].deltaHits}]`,
    )
  }
  console.log('gates:', JSON.stringify(gates))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
