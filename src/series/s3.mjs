import { history, estimate, choose, mark, slots } from './base.mjs'
export const compare = [
  ['related', 'mixed'],
  ['indexed', 'mixed'],
]
export function run(r, best) {
  const a = history(r, best).map((obs, id) => ({ id, device: 'local', obs }))
  const b = slots(8, (i) => ({ id: 8 + i, device: 'other', obs: [i % 2, Number(r() < 0.5)] }))
  const archive = [...a, ...b],
    arms = {},
    scores = {}
  for (const [name, pool] of Object.entries({
    empty: [],
    related: a,
    other: b,
    mixed: archive,
    reverse: [...b, ...a],
    indexed: archive,
  })) {
    const relevant = (e) => e.device === 'local'
    const fetched = (name === 'indexed' ? pool.filter(relevant) : pool).slice(-4)
    const used = fetched.filter(relevant)
    const p = estimate(used.map((e) => e.obs)),
      action = choose(p)
    arms[name] = {
      pool: pool.map((e) => e.id),
      fetched: fetched.map((e) => e.id),
      used: used.map((e) => e.id),
      p,
      action,
    }
    scores[name] = { ...mark([action], best), reads: fetched.length, hits: used.length }
  }
  return { archive, arms, scores }
}
