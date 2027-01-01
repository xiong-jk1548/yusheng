import { schedule } from '../probe.mjs'
import { slots, mean, history, estimate, sample, choose, mark } from './base.mjs'
export const compare = [
  ['timed', 'early'],
  ['timed', 'late'],
]
export function run(r, best) {
  const start = history(r, best, 16),
    regular = slots(16, () => r()),
    extra = slots(16, () => [r(), r()])
  const arms = {},
    scores = {}
  for (const rule of ['early', 'late', 'timed']) {
    const phases = slots(4, (phase) => {
      const change = 4 + phase,
        h = [...start]
      let available = true
      const rows = regular.map((u, i) => {
        if (i % 4 === 0) available = true
        const k = i % 2,
          y = sample(u, k, best ^ Number(i >= change))
        h.push([k, y])
        const prior = estimate(h),
          initial = choose(prior)
        const paid = schedule(rule, i % 4, available, initial)
        const probe = paid ? extra[i].map((v, a) => sample(v, a, best ^ Number(i >= change))) : null
        if (paid) {
          available = false
          probe.forEach((v, a) => h.push([a, v]))
        }
        const p = estimate(h)
        return { k, y, prior, initial, probe, p, action: choose(p) }
      })
      const score = mark(
        rows.slice(change, change + 8).map((x) => x.action),
        1 - best,
      )
      scores[rule + phase] = score
      return { change, rows, score }
    })
    arms[rule] = phases
    scores[rule] = Object.fromEntries(
      ['correct', 'wrong', 'rest'].map((k) => [k, mean(phases.map((p) => p.score[k]))]),
    )
  }
  return { start, regular, extra, arms, scores }
}
