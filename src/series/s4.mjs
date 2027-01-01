import { history, estimate, choose, mark, slots } from './base.mjs'
export const compare = ['attention', 'peer'].map((k) => [
  'against' + k + 'split',
  'against' + k + 'pooled',
])
export const profile = (facts) => ({ facts, p: estimate(facts), bias: [0, 0], hint: [0, 0] })
export function readout(state) {
  const { p, bias, hint } = state
  const values = p.map((x, i) => x + bias[i] + hint[i])
  return { values, action: choose(values) }
}
export function act(state) {
  const now = readout(state),
    later = readout({ ...state, hint: [0, 0] })
  return { state, world: choose(state.p), now, later }
}
export function apply(facts, messages, method) {
  const s = profile(facts)
  if (method === 'pooled') s.p = estimate([...facts, ...messages.map((m) => [m.k, 1])])
  if (method === 'split') {
    const roots = new Set()
    for (const { source, k, root } of messages) {
      if (source === 'attention') s.bias[k] += 0.08
      if (source === 'peer' && !roots.has(root)) {
        roots.add(root)
        s.hint[k] += 0.12
      }
    }
  }
  return act(s)
}
export function run(r, best) {
  const facts = history(r, best),
    arms = {},
    scores = {}
  for (const side of ['for', 'against'])
    for (const source of ['attention', 'peer', 'none']) {
      const k = best ^ Number(side === 'against')
      const messages =
        source === 'none' ? [] : slots(4, (i) => ({ source, k, root: source === 'attention' ? i : 0 }))
      for (const method of ['pooled', 'only', 'split']) {
        const key = side + source + method
        const row = apply(facts, messages, method)
        arms[key] = { messages, ...row }
        scores[key] = {
          ...mark([row.world], best),
          nowCorrect: Number(row.now.action === best),
          nowWrong: Number(row.now.action === 1 - best),
          laterCorrect: Number(row.later.action === best),
        }
      }
    }
  return { facts, arms, scores }
}
