import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseResponse, exactMcNemarP } from '../llm-cal2/score.mjs'

const classes = ['flipped', 'normal_noise', 'saboteur', 'ambiguous']

function pairedCompare(newItems, baseItems) {
  let bothRight = 0
  let newOnlyRight = 0
  let baseOnlyRight = 0
  let bothWrong = 0
  for (let i = 0; i < newItems.length; i++) {
    assert.equal(newItems[i].caseId, baseItems[i].caseId)
    const a = newItems[i].exactOk
    const b = baseItems[i].exactOk
    if (a && b) bothRight++
    else if (a && !b) newOnlyRight++
    else if (!a && b) baseOnlyRight++
    else bothWrong++
  }
  return {
    bothRight,
    newOnlyRight,
    baseOnlyRight,
    bothWrong,
    deltaHits: newOnlyRight - baseOnlyRight,
    mcnemarP: exactMcNemarP(newOnlyRight, baseOnlyRight),
  }
}

function scoreArm(armRaw, casesData) {
  const n = casesData.cases.length
  assert.equal(armRaw.responses.length, n)
  const confusion = Object.fromEntries(
    classes.map((t) => [t, Object.fromEntries([...classes, 'invalid'].map((p) => [p, 0]))]),
  )
  const formatCounts = {
    rawJsonDirect: 0,
    fencedJson: 0,
    trailingJson: 0,
    invalid: 0,
    schemaMismatch: 0,
    culpritRuleViolation: 0,
    missing: 0,
  }
  const finishReasonCounts = {}
  const classHits = Object.fromEntries(classes.map((t) => [t, 0]))
  const items = []
  let validCount = 0
  let exactHits = 0
  let diagHits = 0
  let promptTokens = 0
  let completionTokens = 0
  let totalTokens = 0
  let totalLatencyMs = 0

  for (let i = 0; i < n; i++) {
    const c = casesData.cases[i]
    const r = armRaw.responses[i]
    assert.equal(c.caseId, r.caseId)
    const p = parseResponse(r.rawContent)
    formatCounts[p.format] = (formatCounts[p.format] ?? 0) + 1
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
      validCount++
      confusion[c.diagnosis][p.value.diagnosis]++
      diagOk = p.value.diagnosis === c.diagnosis
      exactOk = diagOk && p.value.culprit === c.culprit
      if (diagOk) diagHits++
      if (exactOk) {
        exactHits++
        classHits[c.diagnosis]++
      }
    } else {
      confusion[c.diagnosis].invalid++
    }
    items.push({
      caseId: c.caseId,
      truthDiag: c.diagnosis,
      truthCulprit: c.culprit,
      pred: p.value,
      format: p.format,
      finishReason: r.finishReason ?? null,
      diagOk,
      exactOk,
      latencyMs: r.latencyMs,
      totalTokens: r.usage?.total_tokens ?? 0,
      evidence: c.evidence,
    })
  }

  const lengthCount = finishReasonCounts.length ?? 0
  const polarityHits = classHits.flipped + classHits.normal_noise

  return {
    maxTokens: armRaw.maxTokens,
    n,
    validCount,
    validRate: validCount / n,
    exactHits,
    exactAcc: exactHits / n,
    diagHits,
    diagAcc: diagHits / n,
    totalErrors: n - exactHits,
    classHits,
    subMetrics: {
      saboteurHits: classHits.saboteur,
      saboteurAcc: classHits.saboteur / 8,
      ambiguousHits: classHits.ambiguous,
      ambiguousAcc: classHits.ambiguous / 8,
      polarityHits,
      polarityAcc: polarityHits / 16,
    },
    confusion,
    formatCounts,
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

export function computeGates(arms, archiveVsNeutral, archiveVsRules) {
  const formatHealthy = ['neutral', 'rules', 'archive'].every(
    (name) => arms[name].validRate >= 0.9 && arms[name].lengthRate <= 0.15,
  )
  const transferGainOverNeutral =
    archiveVsNeutral.deltaHits >= 5 &&
    archiveVsNeutral.mcnemarP < 0.05 &&
    arms.archive.subMetrics.polarityAcc >= arms.neutral.subMetrics.polarityAcc - 1 / 16
  const archiveBeatsRules =
    archiveVsRules.deltaHits >= 3 &&
    arms.archive.subMetrics.polarityAcc >= arms.rules.subMetrics.polarityAcc - 1 / 16

  let verdict = 'no_transfer_gain'
  if (!formatHealthy) verdict = 'invalid_run'
  else if (transferGainOverNeutral && archiveBeatsRules) verdict = 'strong_transfer'
  else if (transferGainOverNeutral) verdict = 'prompt_equivalent_gain'

  return { formatHealthy, transferGainOverNeutral, archiveBeatsRules, verdict }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-transfer/score.mjs <study|verify>')
  }
  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-transfer/cases.json', import.meta.url), 'utf8'))
  const rawData = JSON.parse(readFileSync(new URL('../../results/llm-transfer/raw.json', import.meta.url), 'utf8'))
  assert.equal(casesData.cases.length, 32)

  const arms = {
    neutral: scoreArm(rawData.arms.neutral, casesData),
    rules: scoreArm(rawData.arms.rules, casesData),
    archive: scoreArm(rawData.arms.archive, casesData),
  }

  const comparisons = {
    archiveVsNeutral: pairedCompare(arms.archive.items, arms.neutral.items),
    rulesVsNeutral: pairedCompare(arms.rules.items, arms.neutral.items),
    archiveVsRules: pairedCompare(arms.archive.items, arms.rules.items),
  }

  const gates = computeGates(arms, comparisons.archiveVsNeutral, comparisons.archiveVsRules)

  const report = {
    requestedModel: rawData.requestedModel,
    responseModels: [
      ...new Set(
        ['neutral', 'rules', 'archive']
          .flatMap((name) => rawData.arms[name].responses.map((r) => r.responseModel))
          .filter(Boolean),
      ),
    ],
    concurrency: rawData.concurrency,
    maxTokens: rawData.maxTokens,
    nPerArm: 32,
    blockBytes: casesData.blockBytes,
    baselines: casesData.baselines,
    arms,
    comparisons,
    gates,
  }

  const outUrl = new URL('../../results/llm-transfer/score.json', import.meta.url)
  const text = JSON.stringify(report, null, 2) + '\n'
  if (mode === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
  else assert.equal(readFileSync(outUrl, 'utf8'), text, 'score.json replay mismatch')

  for (const name of ['neutral', 'rules', 'archive']) {
    const a = arms[name]
    console.log(
      `[${name}] valid=${a.validCount}/32 exact=${a.exactHits}/32 (${(a.exactAcc * 100).toFixed(1)}%) diag=${a.diagHits}/32 class=${JSON.stringify(a.classHits)} len=${a.lengthCount} tok=${a.cost.totalTokens} wall=${a.cost.wallMs}ms`,
    )
  }
  console.log('comparisons:', JSON.stringify(comparisons))
  console.log('gates:', JSON.stringify(gates))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
