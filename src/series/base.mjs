import { observe } from '../revision.mjs'
import { choose } from '../probe.mjs'
export { choose }
export const slots = (n, f) => Array.from({ length: n }, (_, i) => f(i))
export const sample = (u, k, best) => Number(u < (k === best ? 0.8 : 0.2))
export const history = (r, best, n = 8) => slots(n, (i) => [i % 2, sample(r(), i % 2, best)])
export function estimate(events) {
  const s = { p: [0.5, 0.5], recent: [[], []] }
  for (const [k, y] of events) observe(s, 'original', k, y)
  return s.p
}
export function mark(actions, best) {
  const correct = actions.filter((a) => a === best).length,
    rest = actions.filter((a) => a === null).length
  return { correct, wrong: actions.length - correct - rest, rest }
}
export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
