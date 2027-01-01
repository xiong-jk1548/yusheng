import { estimate, choose, mark, slots, history, sample } from './base.mjs'
export const compare = [['equal', 'free']]
export function run(r, best) {
  const start = history(r, best, 2),
    tape = slots(32, () => [r(), r(), r()]),
    arms = {},
    scores = {}
  for (const rule of ['free', 'equal', 'replay']) {
    const h = [...start]
    const rows = tape.map(([u, v, pick], i) => {
      const p = estimate(h),
        action = choose(p)
      const [k, y] =
        rule === 'replay'
          ? arms.free[i].event
          : (() => {
              const k = rule === 'equal' ? i % 2 : (action ?? Number(pick < 0.5))
              return [k, sample(k ? v : u, k, best ^ Number(i >= 16))]
            })()
      h.push([k, y])
      return { p, action, event: [k, y] }
    })
    arms[rule] = rows
    const second = rows.slice(16),
      actions = second.map((x) => x.action)
    scores[rule] = {
      ...mark(actions, 1 - best),
      old: second.filter((x) => x.event[0] === best).length,
      delay: actions.includes(1 - best) ? actions.indexOf(1 - best) : 16,
      priorOld: rows.slice(0, 16).filter((x) => x.event[0] === best).length,
    }
  }
  return { start, tape, arms, scores }
}
