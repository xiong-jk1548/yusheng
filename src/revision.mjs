import { random } from './scenario.mjs'
export const rules = ['original', 'frozen', 'decay', 'window']
const round = (x) => Math.round(x * 10000) / 10000
const fresh = () => ({ p: [0.5, 0.5], recent: [[], []] })
export function decide([a, b], gate, pick) {
  if (gate < 0.2) return Number(pick >= 0.5)
  if (Math.abs(Math.round((a - b) * 10000)) < 1000) return null
  return Number(b > a)
}
export function observe(state, rule, k, y) {
  if (y === null || rule === 'frozen') return
  const h = state.recent[k]
  h.push(y)
  if (h.length > 4) h.shift()
  const p = state.p[k]
  state.p[k] = round(rule === 'window' ? h.reduce((a, b) => a + b, 0) / h.length : p + 0.25 * (y - p))
}
// Physical activity indices are fixed. Reverse the pairing of opportunities,
// not the signs of the observed outcomes.
export function run({ seed, mirror, world, sampling, rule }) {
  const rng = random(seed)
  const state = fresh(),
    clean = fresh()
  const kept = [],
    reset = []
  for (let t = 0; t < 64; t++) {
    const draws = [rng(), rng()],
      gate = rng(),
      pick = rng()
    const best = mirror ^ Number(world === 'ABA' && t >= 32 && t < 48)
    const active = t < 16 ? 'original' : rule
    function tick(s) {
      if (active === 'decay') s.p = s.p.map((x) => round(0.5 + 0.96 * (x - 0.5)))
      const prev = [...s.p]
      const choice = decide(prev, gate, mirror ? 1 - pick : pick)
      const actual = t < 16 || sampling === 'paired' ? t % 2 ^ mirror : choice
      const y =
        actual === null || (t >= 16 && t < 32)
          ? null
          : Number(draws[actual ^ mirror] < (actual === best ? 0.8 : 0.2))
      observe(s, active, actual, y)
      return [...prev, choice, actual, y, ...s.p, best]
    }
    kept.push(tick(state))
    if (t >= 48) reset.push(tick(clean))
  }
  return { kept, reset }
}
export function metrics(rows) {
  let correct = 0,
    wrong = 0,
    rest = 0,
    longest = 0,
    streak = 0,
    last = false,
    delay = 16,
    cost = 0,
    seen = 0,
    success = 0
  for (const [i, [, , choice, actual, y, , , best]] of rows.entries()) {
    const ok = choice === best
    if (ok) correct++
    else if (choice === null) rest++
    else wrong++
    streak = !ok && choice !== null ? streak + 1 : 0
    longest = Math.max(longest, streak)
    if (ok && last) delay = Math.min(delay, i - 1)
    last = ok
    cost += Number(actual !== null)
    seen += Number(y !== null)
    success += y ?? 0
  }
  return { correct, wrong, rest, longest, delay, cost, seen, success }
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
function average(rows) {
  return Object.fromEntries(Object.keys(rows[0]).map((k) => [k, mean(rows.map((x) => x[k]))]))
}
function paired(a, b) {
  const d = a.map((x, i) => x - b[i])
  return {
    difference: mean(d),
    wins: d.filter((x) => x > 0).length,
    ties: d.filter((x) => !x).length,
    losses: d.filter((x) => x < 0).length,
  }
}
export function study() {
  const traces = [],
    summary = {}
  for (const sampling of ['paired', 'free']) {
    const block = (summary[sampling] = {})
    for (const world of ['ABA', 'AAA']) {
      const groups = (block[world] = {})
      for (const rule of rules) {
        const rows = []
        for (let i = 1; i <= 16; i++) {
          const seed = i * 104729
          const pair = [0, 1].map((mirror) => {
            const spec = { seed, mirror, world, sampling, rule }
            const trace = run(spec)
            traces.push({ ...spec, ...trace })
            return trace
          })
          const gap = (t) => Math.abs(pair[0].kept[t][5] - pair[1].kept[t][5])
          const parts = [0, 16, 32, 48, 64].map((t) =>
            average(pair.map((x) => metrics(t === 64 ? x.reset : x.kept.slice(t, t + 16)))),
          )
          rows.push({ seed, before: round(gap(15)), after: round(gap(31)), parts })
        }
        const parts = rows[0].parts.map((_, i) => average(rows.map((x) => x.parts[i])))
        const score = (i) => rows.map((x) => x.parts[i].correct)
        groups[rule] = {
          before: mean(rows.map((x) => x.before)),
          after: mean(rows.map((x) => x.after)),
          parts,
          retainedVsReset: paired(score(3), score(4)),
          rows,
        }
      }
      for (const [a, b] of [
        ['decay', 'original'],
        ['original', 'frozen'],
        ['window', 'original'],
      ]) {
        const values = (name, k) => groups[name].rows.map((x) => x.parts[2][k])
        groups[a].comparison = {
          against: b,
          correct: paired(values(a, 'correct'), values(b, 'correct')),
          faster: paired(values(b, 'delay'), values(a, 'delay')),
        }
      }
    }
    const d = block.ABA.decay
    block.criteria = {
      faster: d.comparison.faster.wins >= 12,
      more: d.comparison.correct.difference >= 1,
      stable: block.AAA.decay.comparison.correct.difference >= -0.5,
      retained: d.after >= 0.8 * d.before,
    }
  }
  return { summary, traces }
}
