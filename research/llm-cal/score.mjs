import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const validDiag = new Set(['flipped', 'normal_noise', 'saboteur', 'ambiguous'])
const validCulprit = new Set(['none', 'a', 'b', 'c', 'd'])
const classes = ['flipped', 'normal_noise', 'saboteur', 'ambiguous']

export function parseResponse(raw) {
  if (typeof raw !== 'string') return { ok: false, format: 'missing', value: null }
  const trimmed = raw.trim()
  let parsed = null
  let format = 'rawJsonDirect'
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
    if (!m) return { ok: false, format: 'invalid', value: null }
    format = 'fencedJson'
    try {
      parsed = JSON.parse(m[1])
    } catch {
      return { ok: false, format: 'invalid', value: null }
    }
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    !validDiag.has(parsed.diagnosis) ||
    !validCulprit.has(parsed.culprit)
  ) {
    return { ok: false, format: 'schemaMismatch', value: null }
  }
  if (parsed.diagnosis !== 'saboteur' && parsed.culprit !== 'none') {
    return { ok: false, format: 'culpritRuleViolation', value: null }
  }
  if (parsed.diagnosis === 'saboteur' && parsed.culprit === 'none') {
    return { ok: false, format: 'culpritRuleViolation', value: null }
  }
  return { ok: true, format, value: { diagnosis: parsed.diagnosis, culprit: parsed.culprit } }
}

if (process.argv[2] === 'study' || process.argv[2] === 'verify') {
  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const rawData = JSON.parse(readFileSync(new URL('../../results/llm-cal/raw.json', import.meta.url), 'utf8'))
  assert.equal(casesData.cases.length, 24)
  assert.equal(rawData.responses.length, 24)

  const confusion = Object.fromEntries(
    classes.map((t) => [t, Object.fromEntries([...classes, 'invalid'].map((p) => [p, 0]))]),
  )
  const formatCounts = { rawJsonDirect: 0, fencedJson: 0, invalid: 0, schemaMismatch: 0, culpritRuleViolation: 0, missing: 0 }
  const classHits = Object.fromEntries(classes.map((t) => [t, 0]))
  const items = []
  let validCount = 0
  let exactHits = 0
  let diagHits = 0
  let promptTokens = 0
  let completionTokens = 0
  let totalTokens = 0
  let totalLatencyMs = 0

  for (let i = 0; i < 24; i++) {
    const c = casesData.cases[i]
    const r = rawData.responses[i]
    assert.equal(c.caseId, r.caseId)
    const p = parseResponse(r.rawContent)
    formatCounts[p.format] = (formatCounts[p.format] ?? 0) + 1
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
      diagOk,
      exactOk,
      latencyMs: r.latencyMs,
      totalTokens: r.usage?.total_tokens ?? 0,
      evidence: c.evidence,
    })
  }

  const validRate = validCount / 24
  const exactAcc = exactHits / 24
  const diagAcc = diagHits / 24
  const classesWithHit = Object.values(classHits).filter((n) => n >= 1).length
  const totalErrors = 24 - exactHits

  const gates = {
    validFormat: validRate >= 0.9,
    nonSaturatedBand: exactAcc >= 0.35 && exactAcc <= 0.7,
    coverageAndErrors: classesWithHit >= 3 && totalErrors >= 7,
  }
  gates.calibrated = gates.validFormat && gates.nonSaturatedBand && gates.coverageAndErrors

  const report = {
    requestedModel: rawData.requestedModel,
    responseModels: [...new Set(rawData.responses.map((r) => r.responseModel).filter(Boolean))],
    n: 24,
    validCount,
    validRate,
    exactHits,
    exactAcc,
    diagHits,
    diagAcc,
    totalErrors,
    classHits,
    confusion,
    formatCounts,
    baselines: casesData.baselines,
    cost: {
      promptTokens,
      completionTokens,
      totalTokens,
      avgLatencyMs: Math.round(totalLatencyMs / 24),
    },
    gates,
    items,
  }

  const outUrl = new URL('../../results/llm-cal/score.json', import.meta.url)
  const text = JSON.stringify(report, null, 2) + '\n'
  if (process.argv[2] === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
  else assert.ok(readFileSync(outUrl, 'utf8') === text, 'score.json replay mismatch')

  console.log(
    `llm-cal score: valid=${validCount}/24 exact=${exactHits}/24 (${(exactAcc * 100).toFixed(1)}%) diag=${diagHits}/24 (${(diagAcc * 100).toFixed(1)}%) gates=${JSON.stringify(gates)}`,
  )
  console.log('classHits:', JSON.stringify(classHits), 'cost:', JSON.stringify(report.cost))
}
