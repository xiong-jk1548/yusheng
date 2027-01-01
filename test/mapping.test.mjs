import test from 'node:test'
import assert from 'node:assert/strict'
import { environment, features, policy, fit, models, worlds, decide } from '../src/mapping.mjs'
const seed = 15485863
test('both phases cover exactly train, orthogonal grids and matched nuisance', () => {
  for (let i = 1; i <= 20; i++) {
    const m = environment(i * seed, 'M')
    for (const w of worlds) {
      const { train, held, tape } = environment(i * seed, w)
      assert.equal(new Set([...train, ...held].map((r) => r.x.join())).size, 128)
      for (const start of [0, 512]) {
        const half = tape.slice(start, start + 512)
        const counts = new Map(train.map((r) => [r.x.join(), 0]))
        for (const r of half) counts.set(r.x.join(), counts.get(r.x.join()) + 1)
        assert.equal(counts.size, 64)
        for (const row of train) {
          const n = counts.get(row.x.join())
          if (w === 'S') assert((row.aligned === !start ? [12, 13] : [3, 4]).includes(n))
          else assert.equal(n, 8)
        }
      }
      if (w === 'S')
        assert.deepEqual(
          tape.map((r) => r.out),
          m.tape.map((r) => r.out),
        )
      for (const grid of [train, held]) {
        if (w === 'N') assert(grid.every((r) => r.p === 0.5))
        if (w === 'X')
          for (let j = 0; j < 7; j++)
            assert.equal(
              grid.reduce((s, r) => s + r.x[j] * (r.p - 0.5), 0),
              0,
            )
        if (w !== 'M') continue
        const f = grid.map((r) => features(r.x, true))
        assert.equal(f[0].length, 29)
        for (let j = 0; j < 29; j++)
          for (let k = 0; k < j; k++)
            assert.equal(
              f.reduce((s, v) => s + v[j] * v[k], 0),
              0,
            )
      }
    }
  }
})
test('hidden probabilities and unchosen potential outcomes cannot affect trajectories', () => {
  const e = environment(seed, 'M')
  for (const free of [true, false])
    for (const name of models) {
      const old = fit(e, name, seed, free)
      const alt = structuredClone(e)
      for (const r of [...alt.train, ...alt.held]) r.p = 0.5
      alt.tape.forEach((r, i) => {
        for (let k = 0; k < 2; k++)
          if (old.path[i] === '-' || k !== Math.floor(+old.path[i] / 2)) r.out[k] ^= 1
      })
      const other = fit(alt, name, seed, free)
      assert.equal(old.path, other.path)
      assert.deepEqual(old.raw, other.raw)
      assert.equal(old.updates, ['first', 'frozen'].includes(name) ? 0 : old.actions)
      if (!free) assert.equal(old.actions, 1024)
      if (['archive', 'table', 'frozen'].includes(name)) assert(old.raw.before.every((p) => p === 0.5))
    }
  assert.equal(decide(0.45), null)
  assert.equal(decide(0.55), null)
})
test('SGD including hidden layer agrees with finite differences on complementary feedback', () => {
  const x = environment(seed, 'X').held[0].x
  for (const name of ['linear', 'pairs', 'net']) {
    const a = policy(name, seed)
    a.update(x, 1, 1)
    const eps = 1e-5
    const rows = [a.weights, ...a.hidden]
    const targets = rows.map((row) =>
      row.map((v, j) => {
        row[j] = v + eps
        const hi = -Math.log(1 - a.predict(x))
        row[j] = v - eps
        const lo = -Math.log(1 - a.predict(x))
        row[j] = v
        return v - (0.04 * (hi - lo)) / (2 * eps)
      }),
    )
    a.update(x, 0, 1)
    rows.forEach((r, i) => r.forEach((v, j) => assert(Math.abs(v - targets[i][j]) < 1e-9)))
  }
})
