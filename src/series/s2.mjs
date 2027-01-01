import { history, estimate, choose, mark, slots, sample } from './base.mjs'
export const compare = [
  ['return0context', 'return0recent'],
  ['return0context', 'return0drop'],
]
export function retrieve(events, rule, { context, color }) {
  return events
    .filter(
      (e) =>
        rule === 'recent' ||
        (rule === 'color' ? e.color === color : e.context === context && (rule !== 'drop' || e.id >= 8)),
    )
    .slice(-8)
}
export function run(r, best) {
  const archive = [...history(r, best), ...history(r, 1 - best)].map((obs, id) => ({
    id,
    obs,
    context: id < 8 ? 'X' : 'Y',
    color: Number(id >= 8),
  }))
  const future = slots(4, () => r()),
    arms = {},
    scores = {}
  for (const mode of ['return', 'stale'])
    for (const color of [0, 1])
      for (const rule of ['context', 'color', 'recent', 'drop']) {
        const key = mode + color + rule,
          truth = best ^ Number(mode === 'stale')
        const events = [...archive]
        const rows = slots(5, (i) => {
          const hits = retrieve(events, rule, { context: 'X', color })
          const p = estimate(hits.map((e) => e.obs)),
            action = choose(p)
          const obs = i === 4 ? null : [i % 2, sample(future[i], i % 2, truth)]
          if (obs) events.push({ id: 16 + i, obs, context: 'X', color })
          return { ids: hits.map((e) => e.id), p, action, obs }
        })
        arms[key] = rows
        scores[key] = {
          ...mark([rows[0].action], truth),
          postCorrect: mark(
            rows.slice(1).map((e) => e.action),
            truth,
          ).correct,
        }
      }
  return { archive, future, arms, scores }
}
