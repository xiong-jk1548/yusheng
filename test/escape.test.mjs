import test from 'node:test'
import assert from 'node:assert/strict'
import { escapeCase, sequence, update } from '../src/escape.mjs'
import { initial } from '../src/lives.mjs'
import { visible } from '../src/meta.mjs'

test('双向渐变共用环境、潜在读数和抽查，不向行动者公开可靠率', () => {
  for (const phase of ['diagnosis', 'gate', 'trial', 'test']) {
    const a = sequence(7, phase, 'recover'),
      b = sequence(7, phase, 'decay')
    const mask = (xs) => xs.map((e) => ({ ...e, tasks: e.tasks.map(({ claim, ...t }) => t) }))
    assert.deepEqual(mask(a), mask(b))
    assert.notDeepEqual(a, b)
    const matches = (e) => e.tasks.filter((t) => t.claim === t.truth).length
    if (phase === 'diagnosis')
      for (let i = 0; i < a.length; i++) assert.ok((matches(a[i]) - matches(b[i])) * (i - 13.5) >= 0)
  }
})
test('只合并可见已付经验，验证数据不回流，锁定同一历史和试题', () => {
  const poison = {
    check: false,
    get reading() {
      throw Error('未购')
    },
  }
  assert.deepEqual(update(initial(), [poison]), initial())
  for (const direction of ['recover', 'decay']) {
    const { training, ledger, arms } = escapeCase(7, 'rumor', direction)
    assert.deepEqual(arms.A.state, training.state)
    assert.deepEqual(arms.B.state, update(training.state, visible(ledger.plain.runs)))
    assert.deepEqual(arms.C.state, update(training.state, visible(ledger.audit.runs)))
    assert.deepEqual(arms.C.state, arms.D.state)
    assert.deepEqual(arms.C.diagnostic, arms.D.diagnostic)
    for (const arm of Object.values(arms)) {
      assert.equal(arm.metrics.calls, 448)
      assert.equal(arm.cost.calls, 896 + 448 * arm.validation.length)
      assert.ok(arm.voluntary + arm.lotteryOnly <= arm.metrics.changes)
      const labels = (r) => r.runs.flatMap((e) => e.rows.map((t) => [t.cue, t.truth, t.claim]))
      assert.deepEqual(labels(ledger[arm.keys.at(-1)]), labels(ledger['test/A']))
    }
    if (arms.D.active === 'keep') assert.deepEqual(ledger['test/D'].runs, ledger['test/C'].runs)
  }
})
