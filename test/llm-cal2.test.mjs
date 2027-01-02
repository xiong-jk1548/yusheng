import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseLogLines, verifyPublicEvidence } from '../research/llm-cal2/prompts.mjs'
import { parseResponse, exactMcNemarP } from '../research/llm-cal2/score.mjs'

test('inputs.json matches 24 source cases, reproduces public evidence, and leaks zero answers', () => {
  const casesData = JSON.parse(readFileSync(new URL('../results/llm-cal/cases.json', import.meta.url), 'utf8'))
  const inputsData = JSON.parse(readFileSync(new URL('../results/llm-cal2/inputs.json', import.meta.url), 'utf8'))
  assert.equal(casesData.cases.length, 24)
  assert.equal(inputsData.arms.scratchpad.length, 24)
  assert.equal(inputsData.arms.precomputed.length, 24)

  const forbidden = [
    'delta=',
    'truth',
    'flipped_truth',
    'normalHits',
    'flippedHits',
    'zeroEvents',
    'safeRuins',
    'safeRuin',
  ]
  for (let i = 0; i < 24; i++) {
    const c = casesData.cases[i]
    const s = inputsData.arms.scratchpad[i]
    const p = inputsData.arms.precomputed[i]
    assert.equal(s.caseId, c.caseId)
    assert.equal(p.caseId, c.caseId)

    const rounds = parseLogLines(c.prompt)
    assert.deepEqual(verifyPublicEvidence(rounds), c.evidence)

    for (const prompt of [s.prompt, p.prompt]) {
      for (const word of forbidden) {
        assert.ok(!prompt.includes(word), `Forbidden token "${word}" leaked in ${c.caseId}`)
      }
      assert.ok(!prompt.includes(`saboteur is ${c.culprit}`), `Culprit leaked in ${c.caseId}`)
    }
  }
})

test('parseResponse extracts direct, fenced, and trailing JSON while rejecting invalid outputs', () => {
  assert.deepEqual(parseResponse('{"diagnosis":"flipped","culprit":"none"}'), {
    ok: true,
    format: 'rawJsonDirect',
    value: { diagnosis: 'flipped', culprit: 'none' },
  })
  assert.deepEqual(parseResponse('Draft note\n```json\n{"diagnosis":"saboteur","culprit":"b"}\n```'), {
    ok: true,
    format: 'fencedJson',
    value: { diagnosis: 'saboteur', culprit: 'b' },
  })
  assert.deepEqual(
    parseResponse('Check cycle 1: compat={-1}, note "{brace in text}"\n{"diagnosis":"normal_noise","culprit":"none"}'),
    {
      ok: true,
      format: 'trailingJson',
      value: { diagnosis: 'normal_noise', culprit: 'none' },
    },
  )
  assert.deepEqual(
    parseResponse('Ignore old {"foo": 1} and brace {bad}\nFinal: {"diagnosis":"ambiguous","culprit":"none"}'),
    {
      ok: true,
      format: 'trailingJson',
      value: { diagnosis: 'ambiguous', culprit: 'none' },
    },
  )
  assert.deepEqual(
    parseResponse('Wrapped {notes {"diagnosis":"flipped","culprit":"none"}}'),
    {
      ok: true,
      format: 'trailingJson',
      value: { diagnosis: 'flipped', culprit: 'none' },
    },
  )
  assert.equal(parseResponse('Truncated without json {"diagnosis":"flipped"').ok, false)
  assert.equal(parseResponse('{"diagnosis":"flipped","culprit":"a"}').ok, false)
  assert.equal(parseResponse('{"diagnosis":"saboteur","culprit":"none"}').ok, false)
  assert.equal(parseResponse('{"diagnosis":"unknown","culprit":"none"}').ok, false)
  assert.equal(parseResponse('   ').ok, false)
})

test('exactMcNemarP matches analytical exact binomial values', () => {
  assert.equal(exactMcNemarP(0, 0), 1)
  assert.ok(Math.abs(exactMcNemarP(10, 0) - 2 / 1024) < 1e-12)
  assert.ok(Math.abs(exactMcNemarP(0, 10) - 2 / 1024) < 1e-12)
  assert.equal(exactMcNemarP(2, 2), 1)
})

test('raw and score artifacts are complete, gate-consistent, and contain no API key', () => {
  const rawText = readFileSync(new URL('../results/llm-cal2/raw.json', import.meta.url), 'utf8')
  const scoreText = readFileSync(new URL('../results/llm-cal2/score.json', import.meta.url), 'utf8')
  for (const txt of [rawText, scoreText]) {
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(txt))
    assert.ok(!/"authorization"\s*:/i.test(txt))
    if (process.env.YUSHENG_LLM_API_KEY) {
      assert.ok(!txt.includes(process.env.YUSHENG_LLM_API_KEY))
    }
  }

  const raw = JSON.parse(rawText)
  const score = JSON.parse(scoreText)
  assert.equal(raw.totalCount, 48)
  assert.equal(raw.concurrency, 3)
  assert.equal(raw.arms.scratchpad.responses.length, 24)
  assert.equal(raw.arms.precomputed.responses.length, 24)

  for (const name of ['scratchpad', 'precomputed']) {
    const a = score.arms[name]
    assert.equal(a.n, 24)
    const matSum = Object.values(a.confusion)
      .flatMap((row) => Object.values(row))
      .reduce((acc, v) => acc + v, 0)
    assert.equal(matSum, 24)
    const g = a.gates
    assert.equal(g.validFormat, a.validRate >= 0.9)
    assert.equal(g.nonSaturatedBand, a.exactAcc >= 0.35 && a.exactAcc <= 0.7)
    const hitClasses = Object.values(a.classHits).filter((n) => n >= 1).length
    assert.equal(g.coverageAndErrors, hitClasses >= 3 && a.totalErrors >= 7)
    assert.equal(g.calibrated, g.validFormat && g.nonSaturatedBand && g.coverageAndErrors)
  }
})
