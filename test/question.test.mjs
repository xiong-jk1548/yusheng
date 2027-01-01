import assert from 'node:assert/strict'
import test from 'node:test'
import { calibrate, select, predict, forecast } from '../src/question.mjs'
import { design, packet, simulate, observe, modes } from '../src/question-world.mjs'
import { analyse } from '../question-study.mjs'

// Hand-calculated: columns 0 and 1 are complements. Column 2 is independent.
const synthetic = {
  columns: [
    [0, 0, 1, 1],
    [1, 1, 0, 0],
    [0, 1, 0, 1],
  ],
}
const issue = { filter: 0, light: 0 }
const soft = { filter: 1, light: 1, accuracy: 5 / 8 }
const sharp = { filter: 2, light: 0, accuracy: 7 / 8 }
test('general information prefers precision, focal information prefers diagnosticity', () => {
  assert.equal(select('G', synthetic, [soft, sharp], 0.2), 1)
  assert.equal(select('Q', synthetic, [soft, sharp], 0.2, issue), 0)
  assert.equal(select('F', synthetic, [sharp, soft], 0.2, issue), 1)
  assert.deepEqual(predict(synthetic, issue, 0, { option: sharp, mark: 1 }), { p: 0.5, answer: 0 })
  assert.deepEqual(predict(synthetic, issue, 0, { option: soft, mark: 1 }), { p: 0.625, answer: 1 })
  assert.deepEqual(predict(synthetic, issue, 0, { option: soft, mark: 0 }), { p: 0.375, answer: 0 })
  assert.equal(forecast(synthetic, { option: soft, mark: 1 }, { filter: 0, light: 1 }, 0), 0)
})
test('matching is distinguishable on a fixture with two relevant probes', () => {
  const both = [soft, { ...soft, accuracy: 7 / 8 }]
  assert.equal(select('Q', synthetic, both, 0.2, issue), 1)
  assert.equal(select('F', synthetic, both, 0.2, issue), 0)
})
test('views are copied and invariant to hidden facts and unobserved outcomes', () => {
  const w = design(8),
    model = calibrate(w.rows)
  const t = w.trials[0],
    alt = structuredClone(t)
  alt.type ^= 3
  for (const s of alt.signals) {
    s.answer ^= 1
    s.error ^= 1
    s.expected ^= 1
    s.mark ^= 1
  }
  for (const m of modes) {
    const p = packet(m, t, 0, 1)
    assert.deepEqual(p, packet(m, alt, 0, 1))
    assert.deepEqual(Object.keys(p.options[0]).sort(), ['accuracy', 'filter', 'light'])
    if (m === 'G' || m === 'R') assert.deepEqual(p, packet(m, t, 1, 1))
    else assert.deepEqual(Object.keys(p.question).sort(), ['filter', 'light'])
    p.options[0].light ^= 1
    assert.notDeepEqual(p, packet(m, t, 0, 1))
  }
  alt.signals[0].mark = t.signals[0].mark
  assert.deepEqual(observe(model, t, 0, 0, 0), observe(model, alt, 0, 0, 0))
})
test('disjoint fixture, replay, equal cost, balanced cross and falsification of corrupt logs', () => {
  const w = simulate(design(19))
  assert.deepEqual(w, simulate(design(19)))
  const { totals } = analyse([w])
  assert.equal(totals.G.clear, 32)
  assert.equal(totals.G.relevant, 16)
  assert.equal(totals.R.relevant, 16)
  assert.equal(totals.Q.questionSwitch, 16)
  assert.equal(totals.Q.follow, 16)
  assert.equal(totals.Q.wrongPageChanged, 0)
  assert.equal(totals.Q.spent, 256)
  assert.equal(totals.Q.steps, 128)
  const bad = structuredClone(w)
  bad.runs[0].ledger[0].after.p = 0
  assert.throws(() => analyse([bad]))
  w.runs[0].spent--
  assert.throws(() => analyse([w]))
})
test('a noisy diagnostic reading can overturn a correct initial judgment', () => {
  const model = calibrate(design(22).rows)
  const t = design(22).trials[0]
  const s = t.signals[0]
  t.tie = s.answer
  assert.equal(predict(model, s.question, t.tie).answer, s.answer)
  s.mark ^= 1 - s.error
  const x = observe(model, t, 0, 0, 0)
  assert.notEqual(x.after.answer, s.answer)
  assert.notEqual(x.forecasts[0], s.expected)
})
