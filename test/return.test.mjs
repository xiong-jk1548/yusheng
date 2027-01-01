import test from 'node:test'
import assert from 'node:assert/strict'
import { simulate, scene, history, rules } from '../src/return-world.mjs'
import { gain, choose, draft, revise } from '../src/return.mjs'
import { analyse } from '../return-study.mjs'
import { calibrate } from '../src/question.mjs'

const w = simulate(29),
  t = w.trials[0],
  f = w.frames[0],
  model = calibrate(w.rows)
const event = (who = 0, treatment = 'original') =>
  history(f, who, treatment, t.signals[w.lab.axis[f.authors[who].filter]].answer)
test('two drafts generated locally, even with no difference in earlier public activities', () => {
  const [a, b] = [event(0), event(1)]
  assert.deepEqual(
    a.filter((x) => x.kind !== 'prediction'),
    b.filter((x) => x.kind !== 'prediction'),
  )
  assert.notEqual(a[2].filter, b[2].filter)
  assert.deepEqual(draft(f.photos, f.draws[0]), a[2])
  assert.deepEqual(event(0, 'exchange'), b)
  assert.deepEqual(event(0, 'deleted'), event(1, 'deleted'))
  assert.deepEqual(
    event(0, 'resolved').filter((x) => x.kind !== 'assay'),
    a,
  )
})
test('no unselected signal or future outcome in selector scene', () => {
  const a = scene(model, event(), t, 0, 0.06, 8)
  const changed = structuredClone(t)
  changed.type ^= 3
  for (const s of changed.signals) {
    s.answer ^= 1
    s.error ^= 1
    s.mark ^= 1
    s.expected ^= 1
  }
  const b = scene(model, event(), changed, 0, 0.06, 8)
  assert.deepEqual(a, b)
  assert.deepEqual(Object.keys(a).sort(), ['energy', 'events', 'model', 'offers', 'task'])
  assert.deepEqual(Object.keys(a.offers[0]).sort(), ['accuracy', 'filter', 'light'])
  for (const m of rules) assert.deepEqual(choose(m, a), choose(m, b))
  b.model.columns[0][0] ^= 1
  assert.notDeepEqual(b.model, model)
})
test('gain symmetry, forecast confidence and opportunity costs, rather than prediction sign', () => {
  assert.equal(gain(0.5, 0.875), 0.140625)
  assert.ok(gain(0.875, 0.875) < 0.06)
  assert.ok(gain(0.625, 0.875) > 0.06)
  assert.equal(gain(1, 0.875), 0)
  const s = scene(model, event(), t, 0, 0.06, 8)
  s.offers.forEach((o) => (o.accuracy = 0.875))
  s.events[2].p = 0.625
  const x = choose('P', s).action
  assert.equal(x, w.lab.axis[s.events[2].filter])
  s.events[2].p = 0.375
  assert.equal(choose('P', s).action, x)
  s.events[2].p = 0.875
  assert.equal(choose('P', s).action, 'sort')
  assert.equal(choose('B', s).action, x)
  s.task = 0
  assert.equal(choose('P', s).action, x)
  s.energy = 0
  assert.equal(choose('P', s).action, 'rest')
})
test('receipt must match, latest self-filter and public inventory can survive closure', () => {
  const s = scene(model, event(0, 'resolved'), t, 0, 0, 8)
  for (const m of ['P', 'B']) assert.equal(choose(m, s).action, 'rest')
  for (const m of ['R', 'L']) assert.ok(Number.isInteger(choose(m, s).action))
  s.events.find((x) => x.kind === 'assay').ref = 99
  assert.ok(Number.isInteger(choose('B', s).action))
  assert.equal(revise(model, event(0, 'deleted'), null), null)
})
test('non-study seed replay, paired swaps and independent checks of costs and judgments', () => {
  const r = analyse([w])
  assert.deepEqual(w, simulate(29))
  for (const m of rules) {
    const get = (treatment, who) =>
      w.runs.find((x) => x.rule === m && x.treatment === treatment && x.who === who && x.mirror === 0)
        .ledger
    assert.deepEqual(get('original', 1), get('exchange', 0))
    assert.deepEqual(get('deleted', 0), get('deleted', 1))
  }
  assert.equal(r.totals['R/original'].hit, r.totals['R/original'].miss)
  assert.equal(r.totals['P/resolved'].review, 0)
  const corrupt = structuredClone(w)
  corrupt.runs[0].ledger[0].after.p = -1
  assert.throws(() => analyse([corrupt]))
  const overdraw = structuredClone(w)
  overdraw.runs[3].spent++
  assert.throws(() => analyse([overdraw]))
})
