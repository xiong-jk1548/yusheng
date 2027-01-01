import { random } from './src/scenario.mjs'
import { slots, mean } from './src/series/base.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const [cmd, index] = process.argv.slice(2)
assert.ok(['study', 'verify'].includes(cmd))
assert.ok(/^[1-6]$/.test(index) || (!index && cmd === 'verify'))
for (const j of index ? [Number(index)] : [1, 2, 3, 4, 5, 6]) {
  const { run, compare } = await import('./src/series/s' + j + '.mjs')
  const trials = slots(32, (i) => {
    const seed = (100 * j + i + 1) * 65537,
      best = (i + 1) % 2
    return { seed, best, ...run(random(seed), best) }
  })
  const means = {}
  for (const [name, row] of Object.entries(trials[0].scores)) {
    means[name] = {}
    for (const key of Object.keys(row)) {
      const value = mean(trials.map((t) => t.scores[name][key]))
      assert.ok(Number.isFinite(value))
      means[name][key] = value
    }
  }
  const pairs = compare.map(([a, b, key = 'correct']) => {
    const d = trials.map((t) => t.scores[a][key] - t.scores[b][key])
    const wins = d.filter((x) => x > 0).length
    return {
      a,
      b,
      key,
      delta: mean(d),
      wins,
      ties: d.filter((x) => x === 0).length,
      losses: d.filter((x) => x < 0).length,
    }
  })
  const file = new URL('./results/series-' + j + '.json', import.meta.url)
  const text =
    '{"means":' +
    JSON.stringify(means, null, 2) +
    ',"pairs":' +
    JSON.stringify(pairs, null, 2) +
    ',"trials":[\n' +
    trials.map((x) => JSON.stringify(x)).join(',\n') +
    ']}\n'
  if (cmd === 'study') writeFileSync(file, text, { flag: 'wx' })
  else assert.equal(readFileSync(file, 'utf8') === text, true, 'replay ' + j)
  console.log(
    cmd,
    j,
    pairs.map((x) => [x.a, x.b, x.delta, x.wins, x.ties, x.losses]),
  )
}
