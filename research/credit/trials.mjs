import { world, cycle, seal } from './common.mjs'
import { takeGardenTurn as take } from './fixture.mjs'
import original from '../../results/mapping/garden.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { random } from '../../src/scenario.mjs'
const forks = []
for (const { seed, predictor, rounds } of original) {
  if (predictor !== 'table') continue
  const w = world(seed, 'table')
  for (const [i, expected] of rounds.entries()) {
    if (i % 20 === 9) {
      function branch(forced) {
        const b = structuredClone(w)
        const row = cycle(b, take, { forced })
        assert.deepEqual(row.slice(0, 3), expected.slice(0, 3))
        return {
          row,
          peers: b.garden.steps.map((r) => r.peer ?? null),
          jobs: b.garden.steps.map((r) => r.job),
        }
      }
      const t = branch(['tend']),
        wait = branch(['wait'])
      const direct = branch(['wait', ...t.row[3].slice(1).map((a) => a.split(':')[1])])
      assert.deepEqual(t.peers, direct.peers)
      assert.deepEqual(t.row[3].slice(1), direct.row[3].slice(1))
      assert.equal(direct.row[5], 0)
      assert.equal(direct.row[4] + 2, t.row[4])
      forks.push({ seed, cycle: i + 1, t, wait, direct })
    }
    assert.deepEqual(cycle(w, take), expected)
  }
}
seal('forks', forks)
const rows = []
for (let seed = 9101; seed <= 9120; seed++) {
  const rng = random(seed * 10007)
  const labels = Array.from({ length: 200 }, () => Array.from({ length: 6 }, () => Number(rng() < 0.5)))
  for (const change of [true, false]) {
    let base
    for (const variant of [
      'table',
      'half',
      'quarter',
      'constant',
      'mask',
      'late',
      'early',
      'noise',
      'invert',
    ]) {
      const w = world(seed, 'pairs'),
        g = w.garden
      g.change = change
      const rounds = []
      let probe
      for (let i = 0; i < 200; i++) {
        const mix = i < 50 || variant === 'table' ? 0 : variant === 'quarter' ? 0.25 : 0.5
        const r = cycle(w, take, {
          mix,
          variant,
          noise: labels[i],
          capture: i === 50 ? (x) => (probe = x) : null,
        })
        if (base) assert.deepEqual(r.slice(0, i < 50 ? 7 : 3), base[i].slice(0, i < 50 ? 7 : 3))
        assert(r[4] <= 18)
        rounds.push(r)
      }
      base ??= rounds
      assert.equal(w.brain.usage.turns, 1200)
      assert.equal(w.brain.usage.calls, 0)
      assert.equal(
        Object.values(w.brain.agents)
          .flatMap((a) => a.garden.predictors.pairs.rows)
          .reduce((n, r) => n + r.n, 0),
        1200,
      )
      rows.push({ seed, change, variant, probe, rounds })
    }
  }
}
seal('trials', rows)
console.log('verified', forks.length, 'forks', rows.length, 'worlds')
