import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { environment, models, worlds, fit, measure } from './src/mapping.mjs'
const cmd = process.argv[2]
assert.ok(['study', 'verify'].includes(cmd))
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
function output(k, s) {
  const url = new URL('./results/mapping/' + k + '.json', import.meta.url)
  if (cmd === 'study') writeFileSync(url, s, { flag: 'wx' })
  else assert.ok(readFileSync(url, 'utf8') === s, k + ' mismatch')
}
const summary = {}
for (const w of worlds) {
  const trials = []
  for (let i = 1; i <= 20; i++) {
    const seed = i * 15485863,
      env = environment(seed, w),
      runs = {}
    for (const t of [0, 512])
      assert.equal(new Set(env.tape.slice(t, t + 512).map((row) => row.x.join())).size, 64)
    for (const mode of ['matched', 'free']) {
      runs[mode] = {}
      for (const n of models) {
        const row = fit(env, n, seed, mode === 'free')
        if (mode === 'matched' && runs.matched.first) assert.equal(row.path, runs.matched.first.path)
        if (w === 'S')
          for (const flag of [true, false]) {
            const pick = (i) => env.held[i].aligned === flag
            row.scores[flag ? 'aligned' : 'misleading'] = measure(
              env.held.filter((_, i) => pick(i)),
              row.raw.before.filter((_, i) => pick(i)),
            )
          }
        runs[mode][n] = row
      }
    }
    trials.push({ seed, env, runs })
  }
  output(w, '[\n' + trials.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n')
  summary[w] = {}
  for (const mode of ['matched', 'free']) {
    const block = (summary[w][mode] = {})
    for (const n of models) {
      const xs = trials.map((t) => t.runs[mode][n]),
        m = (block[n] = {})
      for (const k of ['actions', 'success', 'updates']) m[k] = mean(xs.map((x) => x[k]))
      for (const label of Object.keys(xs[0].scores)) {
        m[label] = {}
        for (const k of Object.keys(xs[0].scores[label]))
          m[label][k] = xs[0].scores[label][k] === null ? null : mean(xs.map((x) => x.scores[label][k]))
      }
      if (w === 'M') {
        m.overNeutral = xs.filter((x) => x.scores.before.direction > 0.5).length
        m.overPairs = xs.filter(
          (x, i) => x.scores.before.direction > trials[i].runs[mode].pairs.scores.before.direction,
        ).length
        m.transfer = m.before.direction >= 0.6 && m.overNeutral >= 14 && m.before.mse < m.start.mse
        m.recovery =
          m.end.direction >= m.locked.direction + 0.15 && m.end.direction >= m.before.direction - 0.05
      }
    }
  }
}
const { net, pairs } = summary.M.matched
summary.preferNet =
  net.before.direction >= pairs.before.direction + 0.05 &&
  net.overPairs >= 14 &&
  net.before.mse <= pairs.before.mse &&
  net.before.wrong <= pairs.before.wrong &&
  ['L', 'X'].every(
    (w) => summary[w].matched.net.before.direction >= summary[w].matched.pairs.before.direction - 0.05,
  )
output('summary', JSON.stringify(summary, null, 2) + '\n')
console.log(cmd, 'preferNet', summary.preferNet)
