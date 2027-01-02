const round = (v) => Math.round(v * 10000) / 10000
export const main = ['T', 'L'].flatMap((h) => [...'OGIBDE'].map((t) => h + t))
export const modes = [
  ...main,
  ...['O', 'G'].flatMap((t) => [
    'L' + t + 'fast',
    'L' + t + 'thin',
    'T' + t + 'exact',
    'T' + t + 'norm',
    'L' + t + 'norm',
  ]),
]
export function target(code, y, c, own, total) {
  return {
    O: round(y - 0.45 - c * 0.06),
    G: y - total / 16,
    I: y - own / 4,
    B: y - c * 0.06,
    D: y - own * 0.06,
    E: y - own / 16,
  }[code]
}
export function learner(name) {
  const linear = name[0] === 'L',
    variant = name.slice(2),
    bank = new Map()
  function keys(c, m) {
    if (!linear) return [m + c, m + c.slice(0, 7)]
    const [, soil, tended, phase, job] = c.split('-')
    const a = [m, m + ':s' + soil, m + ':p' + phase]
    if (variant !== 'thin') a.push(m + ':t' + tended, m + ':j' + job)
    return a
  }
  function read(k) {
    if (linear) return k.reduce((s, x) => s + (bank.get(x) ?? 0), 0)
    const cell = bank.get(k[0]),
      common = bank.get(k[1]) ?? 0
    if (variant === 'exact') return cell ?? 0
    return cell === undefined ? common : 0.65 * cell + 0.35 * common
  }
  return {
    predict: (c, m) => read(keys(c, m)),
    update(c, m, y, n) {
      const k = keys(c, m)
      const div = variant === 'norm' ? n : 1
      if (linear) {
        const rate = variant === 'thin' ? 0.06 : variant === 'fast' ? 0.238 / 5 : 0.036
        const d = (rate * (y - read(k))) / div
        for (const f of k) bank.set(f, round((bank.get(f) ?? 0) + d))
      } else
        for (const [i, f] of k.entries()) {
          const v = bank.get(f) ?? 0
          bank.set(f, round(v + ((i ? 0.16 : 0.28) * (y - v)) / div))
        }
    },
  }
}
export function pick(model, obs, bonus, u) {
  const { choices, context } = obs
  const values = choices.map((m) => model.predict(context, m))
  const scores = choices.map((m, i) => round(values[i] + (m === 'help' ? bonus : 0)))
  const pool = choices.filter((_, i) => scores[i] === Math.max(...scores))
  return { scores, values, action: pool[Math.floor(u * pool.length)] }
}
