import test from 'node:test'
import assert from 'node:assert/strict'
import { world, cycle } from '../research/credit/common.mjs'
import { takeGardenTurn } from '../research/credit/fixture.mjs'
import { fresh, update, scores } from '../research/rank/model.mjs'
import { measure } from '../research/rank/score.mjs'
import history from '../results/rank/history.json' with { type: 'json' }
import probes from '../results/rank/probes.json' with { type: 'json' }
import social from '../results/rank/social.json' with { type: 'json' }
test('all rankings reconstruct solely from factual observations with identical shock reads', () => {
  for (const { seed, log } of history) {
    const b = fresh()
    for (const [i, [x, row, z]] of log.entries()) {
      update(b, x, row[3][0].split(':')[1], row[5], row[4], z)
      if (i !== 99 && i !== 199) continue
      for (const p of probes.filter((r) => r.seed === seed && (r.phase === 'later') === (i === 199)))
        for (const c of p.cells) {
          const { host, ...scored } = c.pred
          assert.deepEqual(scores(b, c.x), scored)
          assert(Math.abs(scored.adv.reduce((s, v) => s + v, 0)) < 1e-10)
        }
    }
    const [a, f, l] = probes.filter((r) => r.seed === seed)
    for (const [i, c] of a.cells.entries()) {
      assert.deepEqual(c.pred, f.cells[i].pred)
      for (const [j, t] of c.bands.entries()) {
        assert.equal(t.seed, f.cells[i].bands[j].seed)
        assert.equal(t.seed, l.cells[i].bands[j].seed)
        assert.equal(t.delta + f.cells[i].bands[j].delta, 0)
      }
    }
  }
})
test('old table shadow equals original first-slot selector given identical first-slot samples', () => {
  const w = world(41, 'table'),
    b = fresh()
  for (let i = 0; i < 50; i++) {
    w.garden.cursor = 0
    let first
    const row = cycle(w, takeGardenTurn, { capture: (c) => (first = c) })
    const x = { soil: row[1], weather: row[0], menu: first.choices }
    assert.deepEqual(first.scores, scores(b, x).old)
    update(b, x, first.action, row[5], row[4], 0)
    // Keep the original a-table on the same support by installing the shadow cells.
    const g = w.brain.agents.a.garden
    g.cells = {}
    g.general = {}
    for (const [k, v] of Object.entries(b.old)) {
      const [soil, weather, m] = k.split('/')
      if (weather === '*') g.general['pot-' + soil + '-0.' + m] = v
      else g.cells['pot-' + soil + '-0-' + weather + '-free.' + m] = { value: v, n: 1 }
    }
  }
})
test('host policy produces the same complete trajectories without previews or clearing history', () => {
  for (const { seed, rows } of social.filter((r) => r.mode === 'old')) {
    const w = world(seed, 'table')
    for (const [weather, soil, delta, y, net, steps] of rows) {
      const a = cycle(w)
      assert.deepEqual(a, [
        weather,
        soil,
        delta,
        steps.map((r) => r[0] + ':' + r[1]),
        16 * y - net,
        y,
        net,
      ])
    }
  }
})
test('same bloom need not imply same value, ties split and shared costs count once', () => {
  const x = { menu: ['wait', 'tend'] },
    pred = { tie: [1, 1], act: [0, 1] }
  const r = measure({
    x,
    pred,
    bands: Array(8).fill({
      runs: [
        [1, 3, ['a:wait'], [null]],
        [1, 5, ['a:tend'], ['tend']],
      ],
    }),
  })
  assert.equal(r.estimates.tie.net, 12)
  assert.equal(r.estimates.tie.hit, 0.5)
  assert.equal(r.estimates.act.gain, -2)
})
