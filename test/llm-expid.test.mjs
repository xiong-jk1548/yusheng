import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeGates } from '../research/llm-expid/score.mjs'

test('distilled.json has 9 clean blocks, strictly disjoint C prior IDs, and zero leakage', () => {
  const txt = readFileSync(new URL('../results/llm-expid/distilled.json', import.meta.url), 'utf8')
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(txt))
  assert.ok(!/"authorization"\s*:/i.test(txt))
  if (process.env.YUSHENG_LLM_API_KEY) assert.ok(!txt.includes(process.env.YUSHENG_LLM_API_KEY))

  const d = JSON.parse(txt)
  assert.equal(d.blocks.length, 9)
  const cIds = []
  for (const b of d.blocks) {
    assert.equal(b.finishReason, 'stop')
    assert.ok(b.distilledBlock.length > 0)
    assert.ok(Buffer.byteLength(b.distilledBlock, 'utf8') <= 1500)
    assert.ok(!/\b(?:cal|tr|ds)-\d+/i.test(b.distilledBlock))
    if (b.arm === 'B_rule_only') {
      assert.equal(b.priorIds.length, 0)
      assert.ok(!b.metaPrompt.includes('confusion matrix'))
      assert.ok(!b.metaPrompt.includes('Mistake example'))
    }
    if (b.arm === 'C_real_exp') {
      assert.equal(b.priorIds.length, 6)
      cIds.push(...b.priorIds)
    }
    if (b.arm === 'D_irrelevant_exp') {
      assert.ok(!b.metaPrompt.includes('Mistake example'))
      assert.ok(!b.metaPrompt.includes('Log:\n'))
    }
  }
  assert.equal(new Set(cIds).size, 18)
})

test('expid cases.json has 36 strictly unique seeds, balanced blocks/domains, and strict identifiable saboteurs', () => {
  const priorSeeds = new Set()
  for (const p of ['../results/llm-cal/cases.json', '../results/llm-transfer/cases.json', '../results/llm-distill/cases.json']) {
    const d = JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'))
    for (const c of d.cases) priorSeeds.add(c.seed)
  }
  const ex = JSON.parse(readFileSync(new URL('../results/llm-expid/cases.json', import.meta.url), 'utf8'))
  assert.equal(ex.cases.length, 36)
  const seen = new Set()
  const blockCounts = { 1: 0, 2: 0, 3: 0 }
  const domCounts = { in_domain: 0, rule_shift: 0 }
  const ids = ['a', 'b', 'c', 'd']

  for (const c of ex.cases) {
    assert.ok(!seen.has(c.seed), `Duplicate seed inside expid: ${c.seed}`)
    assert.ok(!priorSeeds.has(c.seed), `Seed overlaps prior rounds: ${c.seed}`)
    seen.add(c.seed)
    blockCounts[c.block]++
    domCounts[c.domain]++
    if (c.diagnosis === 'saboteur') {
      const r = c.evidence.strictSafeRuins
      assert.ok(r[c.culprit] >= 3, `${c.caseId} strictSafeRuins[${c.culprit}]=${r[c.culprit]} < 3`)
      const othersMax = Math.max(...ids.filter((x) => x !== c.culprit).map((x) => r[x]))
      assert.ok(othersMax <= 1, `${c.caseId} othersMax=${othersMax} > 1`)
    }
  }
  assert.deepEqual(blockCounts, { 1: 12, 2: 12, 3: 12 })
  assert.deepEqual(domCounts, { in_domain: 24, rule_shift: 12 })

  const forbidden = ['delta=', 'truth', 'flipped_truth', 'normalHits', 'flippedHits', 'zeroEvents', 'strictSafeRuins']
  for (const armName of ['A_direct', 'B_rule_only', 'C_real_exp', 'D_irrelevant_exp']) {
    assert.equal(ex.arms[armName].length, 36)
    for (let i = 0; i < 36; i++) {
      const c = ex.cases[i]
      const item = ex.arms[armName][i]
      for (const word of forbidden) {
        assert.ok(!item.prompt.includes(word), `Forbidden token "${word}" in ${armName}/${c.caseId}`)
      }
      if (c.domain === 'rule_shift') {
        assert.ok(item.prompt.includes('[0, 5]'))
        assert.ok(item.prompt.includes('AFTER step 2'))
        assert.ok(item.prompt.includes('{3, 4}'))
      }
    }
  }
})

test('raw and score artifacts are complete, gate-consistent, and contain no API key', () => {
  for (const p of ['../results/llm-expid/cases.json', '../results/llm-expid/raw.json', '../results/llm-expid/score.json']) {
    const txt = readFileSync(new URL(p, import.meta.url), 'utf8')
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]+/i.test(txt))
    assert.ok(!/"authorization"\s*:/i.test(txt))
    if (process.env.YUSHENG_LLM_API_KEY) assert.ok(!txt.includes(process.env.YUSHENG_LLM_API_KEY))
  }
  const raw = JSON.parse(readFileSync(new URL('../results/llm-expid/raw.json', import.meta.url), 'utf8'))
  const score = JSON.parse(readFileSync(new URL('../results/llm-expid/score.json', import.meta.url), 'utf8'))
  assert.equal(raw.totalCount, 144)
  assert.equal(raw.concurrency, 2)
  for (const name of ['A_direct', 'B_rule_only', 'C_real_exp', 'D_irrelevant_exp']) {
    assert.equal(raw.arms[name].responses.length, 36)
    const a = score.arms[name]
    const matSum = Object.values(a.confusion).flatMap((row) => Object.values(row)).reduce((x, y) => x + y, 0)
    assert.equal(matSum, 36)
    assert.equal(a.byDomain.in_domain.exactHits + a.byDomain.rule_shift.exactHits, a.exactHits)
    assert.equal(a.byBlock[1].exactHits + a.byBlock[2].exactHits + a.byBlock[3].exactHits, a.exactHits)
  }
  assert.deepEqual(score.gates, computeGates(score.arms, score.comparisons))
})
