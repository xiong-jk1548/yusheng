const jobs = ['water', 'drain', 'tend']
const dimensions = [5, 2, 4, 4]
const width = (mode) => (mode === 'pairs' ? 98 : 16)
const enabledMode = (mode) => mode === 'pairs' || mode === 'linear'
function active(context, mode) {
  const [, m, t, p, o] = context.split('-')
  const u = [+m, +t, ['heat', 'rain', 'mild', 'late'].indexOf(p), [...jobs, 'free'].indexOf(o)]
  const indices = [0]
  let base = 1
  for (const [i, d] of dimensions.entries()) {
    indices.push(base + u[i])
    base += d
  }
  if (mode === 'pairs')
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < i; j++) {
        indices.push(base + u[i] * dimensions[j] + u[j])
        base += dimensions[i] * dimensions[j]
      }
  return indices
}
export function predict(arm, mode, c) {
  return 1 / (1 + Math.exp(-active(c, mode).reduce((s, j) => s + (arm[mode]?.[j] ?? 0), 0)))
}
export function train(arm, mode, c, y) {
  const p = predict(arm, mode, c),
    w = (arm[mode] ??= Array(width(mode)).fill(0))
  for (const j of active(c, mode)) w[j] = Math.max(-2, Math.min(2, w[j] + 0.04 * (y - p)))
}
