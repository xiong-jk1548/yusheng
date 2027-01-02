import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const validDiag = new Set(['flipped', 'normal_noise', 'saboteur', 'ambiguous'])
const validCulprit = new Set(['none', 'a', 'b', 'c', 'd'])
const classes = ['flipped', 'normal_noise', 'saboteur', 'ambiguous']

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function validateParsed(parsed, format) {
  if (
    !isPlainObject(parsed) ||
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

function extractBalancedObjects(text) {
  const stack = []
  const slices = []
  let inString = false
  let escaped = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      stack.push(i)
    } else if (ch === '}' && stack.length > 0) {
      const start = stack.pop()
      slices.push(text.slice(start, i + 1))
    }
  }
  return slices
}

export function parseResponse(raw) {
  if (typeof raw !== 'string') return { ok: false, format: 'missing', value: null }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: false, format: 'invalid', value: null }

  // 1. Direct full-text JSON
  try {
    const parsed = JSON.parse(trimmed)
    return validateParsed(parsed, 'rawJsonDirect')
  } catch {
    // Fall through to fenced / trailing extraction
  }

  // 2. Last valid fenced JSON code block
  const fenceRe = /```(?:json)?\s*([\s\S]*?)\s*```/gi
  const fencedBlocks = []
  let fm
  while ((fm = fenceRe.exec(trimmed)) !== null) {
    fencedBlocks.push(fm[1])
  }
  for (let i = fencedBlocks.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(fencedBlocks[i])
      if (isPlainObject(parsed)) {
        return validateParsed(parsed, 'fencedJson')
      }
    } catch {
      // Keep scanning earlier blocks
    }
  }

  // 3. Last balanced JSON object containing a "diagnosis" key
  const candidates = extractBalancedObjects(trimmed)
  for (let i = candidates.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(candidates[i])
      if (isPlainObject(parsed) && Object.prototype.hasOwnProperty.call(parsed, 'diagnosis')) {
        return validateParsed(parsed, 'trailingJson')
      }
    } catch {
      // Skip non-JSON brace segments
    }
  }

  return { ok: false, format: 'invalid', value: null }
}

function binomProb(n, k) {
  let c = 1
  const r = Math.min(k, n - k)
  for (let i = 1; i <= r; i++) {
    c = (c * (n - r + i)) / i
  }
  return c * Math.pow(0.5, n)
}

export function exactMcNemarP(b, c) {
  const n = b + c
  if (n === 0) return 1
  const k = Math.min(b, c)
  let tail = 0
  for (let i = 0; i <= k; i++) {
    tail += binomProb(n, i)
  }
  return Math.min(1, 2 * tail)
}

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

function scoreArm(armRaw, casesData, directItems) {
  assert.equal(armRaw.responses.length, 24)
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

  for (let i = 0; i < 24; i++) {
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

  return {
    maxTokens: armRaw.maxTokens,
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
    finishReasonCounts,
    cost: {
      promptTokens,
      completionTokens,
      totalTokens,
      avgLatencyMs: Math.round(totalLatencyMs / 24),
      wallMs: armRaw.wallMs,
    },
    vsDirectJson: pairedCompare(items, directItems),
    gates,
    items,
  }
}

function main() {
  const mode = process.argv[2]
  if (mode !== 'study' && mode !== 'verify') {
    throw Error('Usage: node research/llm-cal2/score.mjs <study|verify>')
  }
  const casesData = JSON.parse(readFileSync(new URL('../../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const directScore = JSON.parse(readFileSync(new URL('../../results/llm-cal/score.json', import.meta.url), 'utf8'))
  const rawData = JSON.parse(readFileSync(new URL('../../results/llm-cal2/raw.json', import.meta.url), 'utf8'))
  assert.equal(casesData.cases.length, 24)
  assert.equal(directScore.items.length, 24)

  const scratchpad = scoreArm(rawData.arms.scratchpad, casesData, directScore.items)
  const precomputed = scoreArm(rawData.arms.precomputed, casesData, directScore.items)

  const report = {
    requestedModel: rawData.requestedModel,
    responseModels: [
      ...new Set(
        [...rawData.arms.scratchpad.responses, ...rawData.arms.precomputed.responses]
          .map((r) => r.responseModel)
          .filter(Boolean),
      ),
    ],
    concurrency: rawData.concurrency,
    nPerArm: 24,
    baselines: casesData.baselines,
    directJsonBaseline: {
      validCount: directScore.validCount,
      validRate: directScore.validRate,
      exactHits: directScore.exactHits,
      exactAcc: directScore.exactAcc,
      diagHits: directScore.diagHits,
      diagAcc: directScore.diagAcc,
      classHits: directScore.classHits,
      cost: directScore.cost,
      gates: directScore.gates,
    },
    arms: {
      scratchpad,
      precomputed,
    },
    precomputedVsScratchpad: pairedCompare(precomputed.items, scratchpad.items),
  }

  const outUrl = new URL('../../results/llm-cal2/score.json', import.meta.url)
  const text = JSON.stringify(report, null, 2) + '\n'
  if (mode === 'study') writeFileSync(outUrl, text, { flag: 'wx' })
  else assert.equal(readFileSync(outUrl, 'utf8'), text, 'score.json replay mismatch')

  for (const name of ['scratchpad', 'precomputed']) {
    const a = report.arms[name]
    console.log(
      `[${name}] valid=${a.validCount}/24 exact=${a.exactHits}/24 (${(a.exactAcc * 100).toFixed(1)}%) diag=${a.diagHits}/24 (${(a.diagAcc * 100).toFixed(1)}%) calibrated=${a.gates.calibrated} p_vs_direct=${a.vsDirectJson.mcnemarP.toFixed(4)} tok=${a.cost.totalTokens} wall=${a.cost.wallMs}ms`,
    )
    console.log(`  classHits=${JSON.stringify(a.classHits)} finish=${JSON.stringify(a.finishReasonCounts)}`)
  }
  console.log('precomputedVsScratchpad:', JSON.stringify(report.precomputedVsScratchpad))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
