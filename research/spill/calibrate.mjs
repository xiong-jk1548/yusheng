import { seal, contexts, trial } from './world.mjs'
import { random } from '../../src/scenario.mjs'
import assert from 'node:assert/strict'
const clamp = (m) => Math.max(0, Math.min(4, m))
const menu = (m, t) => [
  'wait',
  ...(m < 4 ? ['water'] : []),
  ...(m > 0 ? ['drain'] : []),
  ...(t ? [] : ['tend']),
]
const move = (m, a) => m + Number(a === 'water') - Number(a === 'drain')
const cost = (a) => ({ wait: 0, water: 3, drain: 2, tend: 2 })[a]
function exact(m, t, n) {
  if (!n) return t && m >= 2 && m <= 3 ? 16 : 0
  const opts = menu(m, t)
  return opts.reduce(
    (s, a) => s + (exact(move(m, a), t || a === 'tend', n - 1) - cost(a)) / opts.length,
    0,
  )
}
const revised = process.argv[3] === 'one'
const prefix = revised ? ['wait', 'wait'] : []
let seed = revised ? 60000000 : 50000000
const rng = random(revised ? 270103 : 270102),
  rows = []
for (const c of contexts)
  for (const flip of [false, true]) {
    const [, soil, t, weather] = c.split('-')
    const arms = menu(+soil, +t)
    const q = {},
      check = {},
      samples = {}
    for (const a of arms) {
      let mass = 0,
        v = 0,
        total = 0
      for (const [miss, p] of [
        [true, 0.08],
        [false, 0.92],
      ]) {
        const d = miss ? 0 : { heat: -1, rain: 1, mild: 0 }[weather] * (flip ? -1 : 1)
        const m = clamp(move(+soil, a) + d),
          b = +t || a === 'tend'
        v += p * (exact(m, b, 3 - prefix.length) - cost(a) - 2 * t)
        function walk(x, y, suffix, w) {
          if (suffix.length < 3) {
            const opts = menu(x, y)
            for (const k of opts) walk(move(x, k), y || k === 'tend', [...suffix, k], w / opts.length)
            return
          }
          const { row, menus } = trial(42, c, a, flip, miss, suffix)
          assert.deepEqual(menus[2], arms)
          let u = m,
            z = b
          for (const [j, k] of suffix.entries()) {
            assert.deepEqual(menus[3 + j], menu(u, z))
            u = move(u, k)
            z = z || k === 'tend'
          }
          assert.equal(row[4], 2 * t + cost(a) + suffix.reduce((s, k) => s + cost(k), 0))
          assert.equal(row[5], +(!!z && u >= 2 && u <= 3))
          mass += w
          total += w * row[6]
        }
        walk(m, b, prefix, p)
      }
      assert(Math.abs(mass - 1) < 1e-9 && Math.abs(v - total) < 1e-9)
      q[a] = v
      check[a] = total
      let sample = 0
      for (let j = 0; j < 512; j++)
        sample += trial(seed++, c, a, flip, rng() < 0.08, prefix).row[6] / 512
      samples[a] = sample
    }
    rows.push({ c, flip, q, check, samples })
  }
const best = (q) =>
  Object.keys(q)
    .filter((k) => Math.max(...Object.values(q)) - q[k] < 1e-9)
    .join()
const errors = rows.flatMap((r) => Object.keys(r.q).map((k) => (r.q[k] - r.samples[k]) ** 2))
const rmse = Math.sqrt(errors.reduce((s, v) => s + v) / errors.length)
const changes = rows.filter(
  (r, i) =>
    !r.flip &&
    ![best(r.q), best(rows[i + 1].q)].some((s) => s.includes(',')) &&
    best(r.q) !== best(rows[i + 1].q),
).length
seal(revised ? 'one' : 'calibration', rows)
console.log({ rmse, changes, actions: errors.length })
assert(rmse <= 0.65 && (revised ? changes > 0 : changes === 0))
