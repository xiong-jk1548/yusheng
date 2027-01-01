import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blocked, rest, branch } from '../src/recovery.mjs'
import { choose } from '../src/series/base.mjs'
const load = (k) =>
  JSON.parse(readFileSync(new URL('../results/' + k + '-traces.json', import.meta.url)))
const raw = load('recovery')
test('structural block agrees with enumeration including equality and near misses', () => {
  for (const a of [0.1, 0.45, 0.5, 0.55, 0.6, 0.7])
    for (const b of [0.4, 0.45, 0.5, 0.5499, 0.55, 0.6]) {
      const p = [a, 1 - a].flatMap((x) => [b, 1 - b].map((y) => (x + y) / 2))
      assert.equal(
        blocked([a, b]),
        p.every((v) => choose([1 - v, v]) === null),
      )
    }
})
test('replayed strata, matched receipt budgets, no forced action, no learning on rest', () => {
  assert.equal(raw.length, 80)
  for (const world of ['keep', 'flip'])
    assert.equal(raw.filter((t) => t.world === world && t.group === 'blocked').length, 17)
  for (const { env, runs, noise, group } of raw) {
    assert.deepEqual(runs.wait.rows, runs.masked.rows)
    assert.deepEqual(runs.wait.start, runs.real.start)
    if (group === 'blocked') assert.equal(runs.wait.result.stuck, 28)
    for (const [name, x] of Object.entries(runs)) {
      const s = x.result
      assert.equal(s.actions + s.stuck + s.local + s.defer, 28)
      assert.equal(s.actions, s.correct + s.wrong)
      assert.equal(s.rest, 4)
      assert.equal(s.cost, s.actions + s.observations * 0.25)
      assert.ok(s.writes <= 72 && s.reads <= 36 && s.observations <= 8)
      if (name === 'A') continue
      const state = structuredClone(x.start)
      x.training.forEach(([before, , k, y, after], i) => {
        const j = parseInt(env[i].visible.cue.join(''), 2)
        assert.deepEqual(state[j], before)
        assert.equal(k, ['real', 'noise'].includes(name) ? i % 2 : null)
        assert.equal(y, name === 'noise' ? noise[i] : name === 'real' ? env[i].potential[i % 2] : null)
        state[j] = after
      })
      assert.deepEqual(state, x.withdrawal)
      let loss = 0
      x.rows.forEach((r, t) => {
        if (rest(t)) return assert.equal(r, null)
        const {
            visible: { cue, live },
            record: [, a, b],
            best,
            potential,
          } = env[t + 8],
          j = parseInt(cue.join(''), 2)
        const [u, v] = x.withdrawal[j]
        const predicted = ((live ? u : 1 - u) + ((b ? a : 1 - a) ? v : 1 - v)) / 2
        loss += (predicted - best) ** 2
        const [before, action, k, y, after] = r.row
        assert.deepEqual(before, state[j])
        assert.equal(action, k)
        assert.equal(y, k === null ? null : potential[k])
        if (action === null) assert.deepEqual(before, after)
        state[j] = after
      })
      assert.deepEqual(state, x.end)
      assert.ok(Math.abs(loss / 28 - s.brier) < 1e-12)
    }
  }
})
test('hidden outcomes, unobserved alternatives and rest do not affect decisions', () => {
  const base = load('applicability').find((x) => x.world === 'keep')
  const { env, noise, runs } = raw[0]
  const copy = structuredClone(env)
  copy.forEach((x, i) => {
    x.best = 1 - x.best
    const k = i < 8 ? i % 2 : runs.real.rows[i - 8]?.row[1]
    x.potential = x.potential.map((y, j) => (k === j ? y : 1 - y))
  })
  assert.deepEqual(branch(base, copy, noise, 'real').rows, runs.real.rows)
})
