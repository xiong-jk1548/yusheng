import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { design, simulate, modes } from './src/question-world.mjs'

// Audit using generator-side algebra, without the selector or inference code.
const bit = (type, a) => (type >> a) & 1
function check({ lab: { axis, flip, types }, rows, trials, runs }) {
  assert.equal(rows.length, 24)
  assert.equal(new Set(rows.map((x) => x.sample * 6 + x.filter)).size, 24)
  for (const z of [0, 1]) {
    const local = rows.filter((r) => r.site === z)
    assert.equal(local.length, 12)
    assert.equal(local.filter((r) => r.pay).length, 6)
    for (const x of [0, 1])
      for (const y of [0, 1]) assert.equal(local.filter((r) => r.light === x && r.mark === y).length, 3)
    for (const r of local)
      assert.equal(r.mark ^ r.light, bit(types[r.sample], axis[r.filter]) ^ flip[r.filter])
  }
  assert.equal(trials.length, 8)
  assert.equal(runs.length, 16)
  for (const [i, t] of trials.entries()) {
    const filters = []
    for (const [a, s] of t.signals.entries()) {
      const { question, option, test } = s
      for (const f of [question.filter, option.filter, test.filter]) {
        assert.equal(axis[f], a)
        filters.push(f)
      }
      assert.equal(s.answer, bit(t.type, a) ^ flip[question.filter])
      assert.equal(s.mark ^ s.error, bit(t.type, a) ^ flip[option.filter] ^ option.light)
      assert.equal(s.expected, bit(t.type, a) ^ flip[test.filter] ^ test.light)
    }
    assert.equal(new Set(filters).size, 6)
    assert.deepEqual(t.signals.map((s) => s.option.accuracy).sort(), [5 / 8, 7 / 8])
    if (i) assert.notEqual(t.signals[0].option.accuracy, trials[i - 1].signals[0].option.accuracy)
  }
}
function counters() {
  return {
    n: 0,
    relevant: 0,
    clear: 0,
    noise: 0,
    initial: 0,
    correct: 0,
    fix: 0,
    harm: 0,
    updated: 0,
    brier: 0,
    transfer: 0,
    other: 0,
    paid: 0,
    questionSwitch: 0,
    follow: 0,
    wrongPageChanged: 0,
    pairCount: 0,
    spent: 0,
    steps: 0,
    highN: 0,
    highRight: 0,
    lowN: 0,
    lowRight: 0,
  }
}
function score(w, mode) {
  const c = counters(),
    { flip } = w.lab
  const get = (q, m) => w.runs.find((r) => r.mode === mode && r.q === q && r.mirror === m)
  for (const q of [0, 1])
    for (const m of [0, 1]) {
      const r = get(q, m)
      assert.equal(r.steps, 32)
      assert.equal(r.spent, 64)
      assert.equal(r.restored, 64)
      c.spent += r.spent
      c.steps += r.steps
      assert.equal(r.ledger.length, 8)
      for (const [i, l] of r.ledger.entries()) {
        const t = w.trials[i],
          a = m ^ l.site,
          s = t.signals[a],
          key = t.signals[q]
        assert.equal(l.energy, 10)
        assert.equal(l.mark, s.mark)
        assert.deepEqual(l.before, { p: 0.5, answer: t.tie })
        const estimate = (f) => s.mark ^ s.option.light ^ flip[s.option.filter] ^ flip[f]
        const guess = a === q ? estimate(key.question.filter) : t.tie
        const p = a !== q ? 0.5 : guess ? s.option.accuracy : 1 - s.option.accuracy
        assert.deepEqual(l.after, { p, answer: guess })
        assert.deepEqual(
          l.forecasts,
          t.signals.map(({ test }, k) => (k === a ? estimate(test.filter) ^ test.light : t.tie)),
        )
        const was = l.before.answer === key.answer,
          ok = l.after.answer === key.answer
        c.n++
        c.relevant += Number(a === q)
        c.clear += Number(s.option.accuracy === 7 / 8)
        c.noise += s.error
        c.paid += t.pay
        c.initial += Number(was)
        c.correct += Number(ok)
        c.fix += Number(!was && ok)
        c.harm += Number(was && !ok)
        c.updated += Number(l.after.p !== l.before.p)
        c.brier += (l.after.p - key.answer) ** 2
        c.transfer += Number(l.forecasts[q] === key.expected)
        c.other += Number(l.forecasts[1 - q] === t.signals[1 - q].expected)
        const tier = key.option.accuracy === 7 / 8 ? 'high' : 'low'
        c[tier + 'N']++
        c[tier + 'Right'] += Number(ok)
        const alt = get(1 - q, m).ledger[i]
        if (q === 0) {
          c.pairCount++
          c.questionSwitch += Number(alt.site !== l.site)
        }
        if (m === 0) c.follow += Number(get(q, 1).ledger[i].site !== l.site)
        // Reuse only the opposite page's chosen observation. If its axis is
        // independent, normalizing over the four calibration rows must yield 1/2.
        const wrong = t.signals[m ^ alt.site]
        const weights = w.lab.types.map((code) => {
          const raw = bit(code, m ^ alt.site) ^ flip[wrong.option.filter] ^ wrong.option.light
          return raw === alt.mark ? wrong.option.accuracy : 1 - wrong.option.accuracy
        })
        const sum = (xs) => xs.reduce((a, b) => a + b, 0)
        const prob =
          sum(weights.map((v, k) => v * (bit(w.lab.types[k], q) ^ flip[key.question.filter]))) /
          sum(weights)
        c.wrongPageChanged += Number(prob !== 0.5)
      }
    }
  assert.equal(c.correct - c.initial, c.fix - c.harm)
  if (mode === 'R' || mode === 'G') assert.equal(c.questionSwitch, 0)
  if (mode === 'Q') assert.equal(c.wrongPageChanged, 0)
  return c
}
export function analyse(worlds) {
  const bySeed = worlds.map((w) => {
    check(w)
    const result = { seed: w.seed }
    for (const mode of modes) result[mode] = score(w, mode)
    for (const mode of modes) assert.equal(result[mode].paid, result.R.paid)
    result.identical = w.runs
      .filter((x) => x.mode === 'Q')
      .every((run) => {
        const f = w.runs.find((x) => x.mode === 'F' && x.q === run.q && x.mirror === run.mirror)
        return JSON.stringify(run.ledger) === JSON.stringify(f.ledger)
      })
    return result
  })
  const totals = {}
  for (const k of modes) {
    const s = (totals[k] = counters())
    for (const w of bySeed) for (const x in s) s[x] += w[k][x]
  }
  const { Q } = totals
  const comparisons = {}
  for (const k of ['R', 'G', 'F']) {
    const delta = bySeed.map((w) => (w.Q.correct - w[k].correct) / w.Q.n)
    const mean = delta.reduce((a, b) => a + b, 0) / delta.length,
      positive = delta.filter((x) => x > 0).length
    comparisons[k] = {
      delta,
      mean,
      positive,
      zero: delta.filter((x) => x === 0).length,
      negative: delta.filter((x) => x < 0).length,
      pass: mean >= 0.05 && positive >= 16,
    }
  }
  const selection = Q.questionSwitch >= 0.9 * Q.pairCount && Q.follow >= 0.9 * Q.pairCount
  const answers =
    comparisons.G.pass &&
    comparisons.R.pass &&
    (Q.correct - Q.initial) / Q.n >= 0.1 &&
    Q.brier / Q.n < 0.25
  return {
    criteria: { selection, answers, beyondMatching: comparisons.F.pass },
    totals,
    comparisons,
    identicalSeeds: bySeed.filter((x) => x.identical).length,
    bySeed,
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cmd = process.argv[2]
  if (!['study', 'verify'].includes(cmd)) throw Error('use study or verify')
  const save = (name, str) => {
    const file = new URL('./results/question-' + name + '.json', import.meta.url)
    if (cmd === 'study') writeFileSync(file, str, { flag: 'wx' })
    else assert.ok(readFileSync(file, 'utf8') === str, name + ' mismatch')
  }
  const worlds = Array.from({ length: 24 }, (_, i) => simulate(design(70201 + i)))
  save('raw', '[\n' + worlds.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n')
  const report = analyse(worlds)
  save('score', JSON.stringify(report, null, 2) + '\n')
  console.log(cmd, report.criteria, report.identicalSeeds, 'matched Q/F seeds')
}
