import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseResponse } from '../research/llm-cal/score.mjs'

test('cases.json has 24 balanced cases and zero answer leakage in prompts', () => {
  const data = JSON.parse(readFileSync(new URL('../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  assert.equal(data.cases.length, 24)
  const counts = {}
  for (const c of data.cases) {
    counts[c.diagnosis] = (counts[c.diagnosis] ?? 0) + 1
    assert(!c.prompt.includes('delta='))
    assert(!c.prompt.includes('truth'))
    assert(!c.prompt.includes('flipped_truth'))
    assert(!c.prompt.includes(`saboteur is ${c.culprit}`))
  }
  assert.deepEqual(counts, { flipped: 6, normal_noise: 6, saboteur: 6, ambiguous: 6 })
})

test('parseResponse handles strict JSON, fenced JSON, and rejects schema violations', () => {
  assert.deepEqual(parseResponse('{"diagnosis":"flipped","culprit":"none"}'), {
    ok: true,
    format: 'rawJsonDirect',
    value: { diagnosis: 'flipped', culprit: 'none' },
  })
  assert.deepEqual(parseResponse('```json\n{"diagnosis":"saboteur","culprit":"b"}\n```'), {
    ok: true,
    format: 'fencedJson',
    value: { diagnosis: 'saboteur', culprit: 'b' },
  })
  assert.equal(parseResponse('{"diagnosis":"flipped","culprit":"a"}').ok, false)
  assert.equal(parseResponse('{"diagnosis":"saboteur","culprit":"none"}').ok, false)
  assert.equal(parseResponse('not json').ok, false)
})

test('raw and score artifacts are complete, consistent, and contain no API key', () => {
  const rawText = readFileSync(new URL('../results/llm-cal/raw.json', import.meta.url), 'utf8')
  const scoreText = readFileSync(new URL('../results/llm-cal/score.json', import.meta.url), 'utf8')
  assert(!/Bearer\s+[A-Za-z0-9._-]+/i.test(rawText) && !/"authorization"\s*:/i.test(rawText))
  assert(!/Bearer\s+[A-Za-z0-9._-]+/i.test(scoreText) && !/"authorization"\s*:/i.test(scoreText))
  if (process.env.YUSHENG_LLM_API_KEY) {
    assert(!rawText.includes(process.env.YUSHENG_LLM_API_KEY))
    assert(!scoreText.includes(process.env.YUSHENG_LLM_API_KEY))
  }

  const raw = JSON.parse(rawText)
  const score = JSON.parse(scoreText)
  assert.equal(raw.responses.length, 24)
  assert.equal(score.n, 24)
  const matSum = Object.values(score.confusion)
    .flatMap((row) => Object.values(row))
    .reduce((a, b) => a + b, 0)
  assert.equal(matSum, 24)
})
