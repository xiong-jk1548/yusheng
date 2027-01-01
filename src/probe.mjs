import { random } from './scenario.mjs'
import { decide, observe, metrics } from './revision.mjs'

export function tape(seed) {
  const r = random(seed),
    samples = (n) => Array.from({ length: n }, r),
    pairs = (n) => Array.from({ length: n }, () => samples(2))
  return { history: samples(16), regular: samples(16), probe: pairs(4), execution: pairs(16) }
}
export const choose = (p) => decide(p, 1, 0)
export function schedule(rule, slot, available, initial) {
  if (!available || rule === 'wait') return false
  if (rule === 'early') return slot === 0
  return slot === 3 || (rule === 'timed' && initial === null)
}
const armNames = ['wait', 'early', 'late', 'timed', 'masked']
const conditions = ['reverse', 'stable', 'shock']
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
function average(rows) {
  return Object.fromEntries(Object.keys(rows[0]).map((k) => [k, mean(rows.map((r) => r[k]))]))
}
export function episode(t, mirror, condition) {
  const state = { p: [0.5, 0.5], recent: [[], []] }
  const history = t.history.map((u, i) => {
    const k = i % 2 ^ mirror,
      y = Number(u < (i % 2 ? 0.2 : 0.8)),
      before = [...state.p]
    observe(state, 'original', k, y)
    return { before, k, y, after: [...state.p] }
  })
  const best = mirror ^ Number(condition === 'reverse')
  const read = (u, k) => Number(u < (k === best ? 0.8 : 0.2))
  const arms = {}
  for (const rule of armNames) {
    const s = structuredClone(state)
    let available = true
    arms[rule] = t.regular.map((u, i) => {
      const slot = i % 4
      if (slot === 0) available = true
      const k = i % 2 ^ mirror,
        y = i === 0 && condition === 'shock' ? 0 : read(u, k)
      const before = [...s.p]
      observe(s, 'original', k, y)
      const prior = [...s.p],
        initial = choose(prior)
      const paid = rule === 'masked' ? arms.timed[i].paid : schedule(rule, slot, available, initial)
      const probe =
        paid && rule !== 'masked'
          ? [0, 1].map((a) => read(t.probe[Math.floor(i / 4)][a ^ mirror], a))
          : null
      if (paid) available = false
      if (probe) probe.forEach((v, a) => observe(s, 'original', a, v))
      const action = choose(s.p)
      const success = action === null ? null : read(t.execution[i][action ^ mirror], action)
      return { before, k, y, prior, initial, paid, probe, after: [...s.p], action, success }
    })
  }
  return { mirror, condition, history, arms, best }
}
export function score(rows, best) {
  const m = metrics(rows.map((r) => [...r.prior, r.action, r.action, r.success, ...r.after, best]))
  const triggered = rows.filter((r) => r.paid && r.initial === null)
  return {
    correct: m.correct,
    wrong: m.wrong,
    rest: m.rest,
    longest: m.longest,
    delay: m.delay,
    success: m.success,
    activity: m.cost,
    probe: rows.filter((r) => r.paid).length * 2,
    triggered: triggered.length,
    directCorrect: triggered.filter((r) => r.action === best).length,
    directWrong: triggered.filter((r) => r.action !== null && r.action !== best).length,
  }
}
function delta(xs, ys) {
  const d = xs.map((x, i) => x - ys[i])
  return {
    mean: mean(d),
    wins: d.filter((x) => x > 0).length,
    ties: d.filter((x) => x === 0).length,
    losses: d.filter((x) => x < 0).length,
  }
}
export function study() {
  const traces = [],
    pairs = []
  for (let i = 1; i <= 32; i++) {
    const seed = i * 130363,
      t = tape(seed),
      row = { seed }
    for (const c of conditions) {
      const twins = [0, 1].map((m) => episode(t, m, c))
      for (const trial of twins) traces.push({ seed, ...trial })
      row[c] = {}
      for (const name of armNames) row[c][name] = average(twins.map((x) => score(x.arms[name], x.best)))
    }
    pairs.push(row)
  }
  const summary = {},
    comparisons = {}
  const list = (c, n, k) => pairs.map((r) => r[c][n][k])
  for (const c of conditions) {
    summary[c] = {}
    comparisons[c] = {}
    for (const n of armNames) {
      summary[c][n] = average(pairs.map((r) => r[c][n]))
      comparisons[c][n] = delta(list(c, 'timed', 'correct'), list(c, n, 'correct'))
    }
  }
  const extraErrors = Object.fromEntries(
    armNames.map((n) => [n, summary.shock[n].wrong - summary.stable[n].wrong]),
  )
  const { reverse } = comparisons
  const criteria = { evidence: reverse.masked.mean >= 1 && reverse.masked.wins >= 20 }
  for (const n of ['early', 'late']) {
    criteria[n] =
      reverse[n].mean >= 0.5 &&
      reverse[n].wins >= 17 &&
      summary.reverse.timed.delay <= summary.reverse[n].delay &&
      ['shock', 'stable'].every((c) => summary[c].timed.wrong - summary[c][n].wrong <= 0.5)
  }
  return { traces, report: { summary, comparisons, extraErrors, criteria, pairs } }
}
