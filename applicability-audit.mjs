// Post hoc diagnostic of sealed rows only. No resampling or training.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const load = (s) =>
  JSON.parse(readFileSync(new URL('./results/applicability' + s + '.json', import.meta.url)))
const raw = load('-traces'),
  report = load('')
assert.equal(raw.length, 120)
function blocked(weights) {
  const [a, b] = weights.map((x) => Math.round(x * 10000))
  return b === undefined
    ? Math.abs(2 * a - 10000) < 1000
    : Math.abs(a + b - 10000) < 1000 && Math.abs(a - b) < 1000
}
for (const world of ['keep', 'flip', 'null']) {
  const trials = raw.filter((t) => t.world === world)
  assert.equal(trials.length, 40)
  for (const arm of Object.keys(report[world].means)) {
    const shadow = arm.startsWith('shadow'),
      n = arm.at(-1)
    const blocks = Array.from({ length: 4 }, () => ({
      correct: 0,
      wrong: 0,
      rest: 0,
      reads: 0,
      updates: 0,
      success: 0,
    }))
    const trapped = [0, 0, 0, 0]
    for (const { traces, env } of trials) {
      const states = Array.from({ length: n === 'G' ? 1 : 4 }, () =>
        'BDG'.includes(n) ? [0.65, 0.8] : [0.65],
      )
      for (const [i, [before, a, k, y, after]] of traces[arm].entries()) {
        const {
          visible: { cue, live },
          record: [, x, z],
          best,
          potential,
        } = env[i]
        const b = Math.floor(i / 32),
          m = blocks[b],
          j = n === 'G' ? 0 : cue[0] * 2 + cue[1]
        assert.deepEqual(states[j], before)
        const tips = [live, z ? x : 1 - x]
        const margin = before.reduce(
          (acc, w, index) => acc + (tips[index] ? 1 : -1) * (2 * Math.round(w * 10000) - 10000),
          0,
        )
        assert.equal(a, Math.abs(margin) < 1000 * before.length ? null : Number(margin > 0))
        assert.equal(k, shadow ? traces.freeA[i][1] : a)
        assert.equal(y, k === null ? null : potential[k])
        if (!shadow && blocked(before)) {
          assert.equal(a, null)
          assert.deepEqual(before, after)
        }
        states[j] = after
        if (i % 32 === 31 && states.every(blocked)) trapped[b]++
        m[a === null ? 'rest' : a === best ? 'correct' : 'wrong']++
        m.reads += before.length - 1
        if (k !== null && 'CDG'.includes(n)) m.updates += before.length
        if (!shadow) m.success += y ?? 0
      }
    }
    blocks.forEach((m, i) => {
      for (const [key, v] of Object.entries(m))
        if (!shadow || key !== 'success') assert.equal(v / 40, report[world].means[arm][i][key])
    })
    if (!shadow && 'CDG'.includes(n)) console.log(world, n, 'all buckets blocked at endpoints', trapped)
  }
}
