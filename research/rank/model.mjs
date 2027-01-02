export const fee = (m) => (m.startsWith('ask-') ? 1 : { wait: 0, tend: 2, drain: 2, water: 3 }[m])
const round = (x) => Math.round(x * 10000) / 10000
const features = ({ soil, weather }) => [0, 1 + soil, 6 + ['heat', 'rain', 'mild'].indexOf(weather)]
const read = (bank, m, x) => features(x).reduce((s, j) => s + (bank[m]?.[j] ?? 0), 0)
function adjust(bank, m, x, error) {
  const w = (bank[m] ??= Array(9).fill(0))
  for (const j of features(x)) w[j] += 0.06 * error
}
function key(x, m, broad = false) {
  return [x.soil, broad ? '*' : x.weather, m].join('/')
}
function record(bank, x, m, y) {
  for (const broad of [true, false]) {
    const k = key(x, m, broad),
      v = bank[k] ?? 0
    bank[k] = round(v + (broad ? 0.16 : 0.28) * (y - v))
  }
}
function table(bank, x, m) {
  const c = bank[key(x, m)],
    g = bank[key(x, m, true)] ?? 0
  return round(c === undefined ? g : 0.65 * c + 0.35 * g)
}
export function fresh() {
  return { old: {}, local: {}, mean: {}, outcome: {}, net: {}, adv: {}, noise: {}, invert: {} }
}
function centered(b, x) {
  const q = x.menu.map((m) => read(b.adv, m, x))
  const avg = q.reduce((a, v) => a + v, 0) / q.length
  return q.map((v) => v - avg)
}
export function scores(b, x) {
  const map = (f) => x.menu.map(f)
  return {
    random: map(() => 0),
    wait: map((m) => +(m === 'wait')),
    old: map((m) => table(b.old, x, m)),
    local: map((m) => table(b.local, x, m)),
    mean: map((m) => (b.mean[m] ? b.mean[m].sum / (2 + b.mean[m].n) : 0)),
    outcome: map((m) => read(b.outcome, m, x)),
    cost: map((m) => read(b.outcome, m, x) - fee(m) / 16),
    net: map((m) => read(b.net, m, x)),
    adv: centered(b, x),
    noise: map((m) => read(b.noise, m, x)),
    invert: map((m) => read(b.invert, m, x)),
  }
}
export function update(b, x, m, bloom, spent, noise) {
  const y = bloom - spent / 16
  record(b.old, x, m, round(bloom - 0.45 - 0.06 * fee(m)))
  record(b.local, x, m, y)
  const a = (b.mean[m] ??= { sum: 0, n: 0 })
  a.sum += y
  a.n++
  for (const [name, t] of [
    ['outcome', bloom - 0.5],
    ['net', y],
    ['noise', noise],
    ['invert', -y],
  ]) {
    adjust(b[name], m, x, t - read(b[name], m, x))
  }
  const residual = y - centered(b, x)[x.menu.indexOf(m)]
  for (const k of x.menu) adjust(b.adv, k, x, residual * (+(k === m) - 1 / x.menu.length))
}
