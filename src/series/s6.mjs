import { history, mark } from './base.mjs'
import { profile, act, apply } from './s4.mjs'
export const compare = []
export function run(r, best) {
  const a = profile(history(r, best)),
    b = profile(a.facts.map(([k, y]) => [1 - k, y]))
  const messages = ['attention', 'peer'].flatMap((source) =>
    Array.from({ length: 4 }, (_, i) => ({ source, k: 1 - best, root: source === 'peer' ? 0 : i })),
  )
  const donor = apply(b.facts, messages, 'split').state
  const arms = {},
    scores = {}
  for (const [key, patch] of Object.entries({
    base: {},
    facts: { facts: b.facts },
    rebuild: b,
    estimate: { p: b.p },
    neutral: { p: [0.5, 0.5] },
    bias: { bias: donor.bias },
    hint: { hint: donor.hint },
  })) {
    const row = act({ ...a, ...patch })
    arms[key] = row
    scores[key] = {
      ...mark([row.now.action], best),
      changed: Number(row.now.action !== arms.base.now.action),
      laterChanged: Number(row.later.action !== arms.base.later.action),
    }
  }
  return { donor, messages, arms, scores }
}
