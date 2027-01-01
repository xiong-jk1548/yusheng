// Pure observation-side functions. No simulator, type map, seeds or test labels.
import { digest, stats, propose } from './interest.mjs'
export function calibrate(rows) {
  const columns = Array.from({ length: 6 }, () => Array(4).fill(null))
  for (const { sample, filter, light, mark } of rows) columns[filter][sample] = light ^ mark
  if (columns.some((c) => c.includes(null))) throw Error('missing calibration')
  const summaries = digest(rows.map((r) => [r.site, r.light, r.mark, r.pay])).map(stats)
  return { columns, summaries }
}
const sum = (values) => values.reduce((a, b) => a + b, 0)
const prior = [0.25, 0.25, 0.25, 0.25]
function update(columns, option, mark) {
  const weights = columns[option.filter].map((x) =>
    (x ^ option.light) === mark ? option.accuracy : 1 - option.accuracy,
  )
  const mass = sum(weights)
  return { probability: mass / 4, posterior: weights.map((w) => w / mass) }
}
function probability(weights, column) {
  return sum(weights.map((w, i) => w * column[i]))
}
function entropy(weights, column) {
  let dist = weights
  if (column) {
    const p = probability(weights, column)
    dist = [p, 1 - p]
  }
  return -sum(dist.map((x) => (x ? x * Math.log2(x) : 0)))
}
function information(columns, o, target) {
  const expected = sum(
    [0, 1].map((mark) => {
      const { probability, posterior } = update(columns, o, mark)
      return probability * entropy(posterior, target)
    }),
  )
  return entropy(prior, target) - expected
}
export function select(mode, { columns, summaries }, options, draw, question) {
  if (mode === 'R') {
    const v = { summaries, blocked: null, cues: options.map((o) => o.light) }
    return propose(v, 'D', 0, draw, 0).z
  }
  const target = question && columns[question.filter]
  const scores = options.map((o) => {
    if (mode === 'G') return information(columns, o)
    if (mode === 'Q' && target) return information(columns, o, target)
    if (mode === 'F' && target) {
      const agree = columns[o.filter].filter((x, i) => x === target[i]).length
      return Math.max(agree, 4 - agree)
    }
    throw Error('invalid strategy or missing record')
  })
  return Math.abs(scores[0] - scores[1]) < 1e-12 ? Number(draw >= 0.5) : Number(scores[1] > scores[0])
}
const guess = (p, tie) => (p === 0.5 ? tie : Number(p > 0.5))
export function predict({ columns }, question, tie, observation) {
  const weights = observation ? update(columns, observation.option, observation.mark).posterior : prior
  const p = probability(weights, columns[question.filter])
  return { p, answer: guess(p, tie) }
}
export function forecast({ columns }, { option, mark }, test, tie) {
  const weights = update(columns, option, mark).posterior
  const p = probability(
    weights,
    columns[test.filter].map((bit) => bit ^ test.light),
  )
  return guess(p, tie)
}
