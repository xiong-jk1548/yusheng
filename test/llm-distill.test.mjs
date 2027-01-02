import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeGates } from '../research/llm-distill/score.mjs'

test('distilled.json is clean, bounded, untruncated, and free of case-id leakage', () => {
  const txt = readFileSync(new URL('../results/llm-distill/distilled.json', import.meta.url), 'utf8')
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(txt))
  assert.ok(!/"authorization"\s*:/i.test(txt))
  if (process.env.YUSHENG_LLM_API_KEY) assert.ok(!txt.includes(process.env.YUSHENG_LLM_API_KEY))

  const d = JSON.parse(txt)
  assert.equal(d.finishReason, 'stop')
  assert.ok(d.distilledBlock.length > 0)
  assert.ok(Buffer.byteLength(d.distilledBlock, 'utf8') <= 1500)
  assert.ok(!/\bcal-\d+/i.test(d.distilledBlock))
  assert.ok(!d.metaPrompt.includes('Static decision checklist'))
})

test('distill cases.json is balanced (32 cases), disjoint from prior rounds, and leaks zero answers', () => {
  const calData = JSON.parse(readFileSync(new URL('../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const trData = JSON.parse(readFileSync(new URL('../results/llm-transfer/cases.json', import.meta.url), 'utf8'))
  const dsData = JSON.parse(readFileSync(new URL('../results/llm-distill/cases.json', import.meta.url), 'utf8'))
  const usedSeeds = new Set([...calData.cases.map((c) => c.seed), ...trData.cases.map((c) => c.seed)])

  assert.equal(dsData.cases.length, 32)
  const diagCounts = {}
  const sabRoles = { a: 0, b: 0, c: 0, d: 0 }
  const ambFlip = { true: 0, false: 0 }

  for (const c of dsData.cases) {
    assert.ok(!usedSeeds.has(c.seed), `Seed overlap detected: ${c.seed}`)
    diagCounts[c.diagnosis] = (diagCounts[c.diagnosis] ?? 0) + 1
    if (c.diagnosis === 'saboteur') sabRoles[c.culprit]++
    if (c.diagnosis === 'ambiguous') ambFlip[String(c.underlyingFlip)]++
  }

  assert.deepEqual(diagCounts, { flipped: 8, normal_noise: 8, saboteur: 8, ambiguous: 8 })
  assert.deepEqual(sabRoles, { a: 2, b: 2, c: 2, d: 2 })
  assert.deepEqual(ambFlip, { true: 4, false: 4 })

  const forbidden = ['delta=', 'truth', 'flipped_truth', 'normalHits', 'flippedHits', 'zeroEvents', 'safeRuins']
  for (const armName of ['neutral', 'distilled', 'rules']) {
    assert.equal(dsData.arms[armName].length, 32)
    for (let i = 0; i < 32; i++) {
      const c = dsData.cases[i]
      const item = dsData.arms[armName][i]
      assert.equal(item.caseId, c.caseId)
      for (const word of forbidden) {
        assert.ok(!item.prompt.includes(word), `Forbidden token "${word}" in ${armName}/${c.caseId}`)
      }
      assert.ok(!item.prompt.includes(`saboteur is ${c.culprit}`))
    }
  }
})

test('raw and score artifacts are complete, gate-consistent, and contain no API key', () => {
  const casesText = readFileSync(new URL('../results/llm-distill/cases.json', import.meta.url), 'utf8')
  const rawText = readFileSync(new URL('../results/llm-distill/raw.json', import.meta.url), 'utf8')
  const scoreText = readFileSync(new URL('../results/llm-distill/score.json', import.meta.url), 'utf8')
  for (const txt of [casesText, rawText, scoreText]) {
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(txt))
    assert.ok(!/"authorization"\s*:/i.test(txt))
    if (process.env.YUSHENG_LLM_API_KEY) assert.ok(!txt.includes(process.env.YUSHENG_LLM_API_KEY))
  }

  const raw = JSON.parse(rawText)
  const score = JSON.parse(scoreText)
  assert.equal(raw.totalCount, 96)
  assert.equal(raw.concurrency, 2)
  assert.equal(raw.maxTokens, 1280)

  for (const name of ['neutral', 'distilled', 'rules']) {
    assert.equal(raw.arms[name].responses.length, 32)
    const a = score.arms[name]
    assert.equal(a.n, 32)
    const matSum = Object.values(a.confusion)
      .flatMap((row) => Object.values(row))
      .reduce((acc, v) => acc + v, 0)
    assert.equal(matSum, 32)
    assert.equal(a.subMetrics.polarityHits, a.classHits.flipped + a.classHits.normal_noise)
  }

  const recomputed = computeGates(
    score.arms,
    score.comparisons.distilledVsNeutral,
    score.comparisons.distilledVsRules,
  )
  assert.deepEqual(score.gates, recomputed)
})
