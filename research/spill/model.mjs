import { learner } from '../factor/model.mjs'
export const names = ['T', 'X', 'L', 'R', 'P', 'Lf', 'Rf']
export function block(c, placebo = false) {
  const [, m, t, h] = c.split('-')
  return t + ':' + ((+m + (placebo ? ['heat', 'rain', 'mild', 'late'].indexOf(h) : 0)) % 5)
}
export function make(k) {
  if (k === 'T' || k === 'X') return learner(k === 'T' ? 'TO' : 'TOexact')
  const map = new Map()
  function part(c) {
    const key = k.startsWith('L') ? 'all' : block(c, k === 'P')
    if (!map.has(key)) map.set(key, learner(k.endsWith('f') ? 'LOfast' : 'LO'))
    return map.get(key)
  }
  return { predict: (c, m) => part(c).predict(c, m), update: (c, ...args) => part(c).update(c, ...args) }
}
export function options(c) {
  const [, s, t] = c.split('-')
  return ['wait', ...(+s < 4 ? ['water'] : []), ...(+s > 0 ? ['drain'] : []), ...(+t ? [] : ['tend'])]
}
export function groups(c) {
  const [, m, t, h] = c.split('-')
  const other = [0, 1, 2, 3, 4].filter((j) => j !== +m)
  const key = (s, b, w) => 'pot-' + s + '-' + b + '-' + w + '-free'
  return {
    self: [c],
    seen: other.map((j) => key(j, t, h)),
    near: ['heat', 'rain', 'mild'].filter((w) => w !== h).map((w) => key(m, t, w)),
    far: other.map((j) => key(j, 1 - t, 'mild')),
  }
}
