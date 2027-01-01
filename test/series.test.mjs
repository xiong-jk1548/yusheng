import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { estimate } from '../src/series/base.mjs'
const cases = (j) =>
  JSON.parse(readFileSync(new URL('../results/series-' + j + '.json', import.meta.url))).trials
test('each phase pays one probe per block and uses current conditions', () => {
  for (const { arms, best, extra } of cases(1)) {
    for (const phases of Object.values(arms))
      for (const { rows, change } of phases) {
        for (let i = 0; i < 16; i += 4)
          assert.equal(rows.slice(i, i + 4).filter((x) => x.probe).length, 1)
        rows.forEach((row, i) => {
          if (row.probe)
            assert.deepEqual(
              row.probe,
              extra[i].map((u, k) => Number(u < (k === (best ^ Number(i >= change)) ? 0.8 : 0.2))),
            )
        })
      }
    for (const rule in arms)
      assert.deepEqual(arms[rule][0].rows.slice(0, 4), arms[rule][3].rows.slice(0, 4))
  }
})
test('no future or decoration access for context, early evidence genuinely removed', () => {
  for (const { arms } of cases(2)) {
    for (const c of ['return', 'stale']) {
      assert.deepEqual(arms[c + '0context'], arms[c + '1context'])
      assert.deepEqual(arms[c + '0context'][0].ids, [0, 1, 2, 3, 4, 5, 6, 7])
      assert.ok(arms[c + '0drop'].every((r) => r.ids.every((i) => i >= 16)))
    }
    assert.deepEqual(arms.return0context[0].p, arms.stale0context[0].p)
  }
})
test('four reads max and no irrelevant updates', () => {
  for (const { arms } of cases(3)) {
    for (const row of Object.values(arms))
      assert.ok(row.fetched.length <= 4 && row.used.every((i) => i < 8))
    for (const k of ['empty', 'other', 'mixed']) assert.deepEqual(arms[k].p, [0.5, 0.5])
    for (const k of ['reverse', 'indexed']) assert.deepEqual(arms[k].used, arms.related.used)
  }
})
test('attention cannot change split beliefs; repeated peer root counted once', () => {
  for (const { arms, facts, best } of cases(4)) {
    for (const [k, v] of Object.entries(arms))
      if (!k.endsWith('pooled')) assert.deepEqual(v.state.p, estimate(facts))
    assert.equal(arms.againstpeersplit.state.hint[1 - best], 0.12)
    assert.deepEqual(arms.againstpeersplit.later, arms.fornoneonly.now)
  }
})
test('selection exposure replay, equal observations and blind first reversal', () => {
  for (const { arms, tape, best } of cases(5)) {
    assert.deepEqual(arms.free, arms.replay)
    for (const rows of Object.values(arms)) {
      assert.equal(rows.length, 32)
      rows.forEach(({ event: [k, y] }, i) =>
        assert.equal(y, Number(tape[i][k] < (k === (best ^ Number(i >= 16)) ? 0.8 : 0.2))),
      )
    }
  }
})
test('surgical swaps and resets stay local', () => {
  for (const { arms: a } of cases(6)) {
    assert.deepEqual(a.facts.now, a.base.now)
    assert.deepEqual(a.rebuild.now, a.estimate.now)
    assert.deepEqual(a.hint.later, a.base.later)
    assert.deepEqual(a.bias.now, a.bias.later)
    assert.deepEqual(a.neutral.state.facts, a.base.state.facts)
  }
})
