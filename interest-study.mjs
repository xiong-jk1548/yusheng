import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { forks, modes, pair, seeds } from './src/interest-world.mjs'

export function count(rows, frames) {
  const n = {
    steps: rows.length,
    prep: 0,
    sky: 0,
    garden: 0,
    read: 0,
    right: 0,
    paid: 0,
    novel: 0,
    idle: 0,
    rest: 0,
    roam: 0,
    drop: 0,
    pause: 0,
    timeout: 0,
    resume: 0,
    redo: 0,
    spent: 0,
    pendingAtBlock: 0,
    afterBlock: 0,
    opportunities: 0,
    outside: 0,
    caught: 0,
    outsideCaught: 0,
  }
  assert.equal(rows.length, frames.length)
  rows.forEach(([act, z, q, cue, guess, mark, pay, novel, level, resumed, timeout], i) => {
    const { blocked, flash } = frames[i]
    assert.ok(level >= 0 && level <= 10)
    n.resume += resumed
    n.timeout += timeout
    if (act === 'catch') n.caught++
    else n[act]++
    if (['prep', 'read', 'redo', 'catch'].includes(act)) {
      assert.notEqual(z, blocked)
      n.spent++
    }
    const active = act !== 'prep' && q !== null
    if (active && q === blocked && frames[i - 1]?.blocked !== blocked) n.pendingAtBlock++
    if (blocked === null && frames[i - 1]?.blocked === 0 && active && q === 0) n.afterBlock++
    if (!active && act !== 'prep') n.idle++
    if (flash !== null && flash !== blocked) {
      n.opportunities++
      if (active && flash !== q) {
        n.outside++
        if (act === 'catch') n.outsideCaught++
      }
    }
    if (act === 'read') {
      assert.equal(z, q)
      assert.equal(mark, frames[i].marks[z][cue])
      assert.equal(pay, frames[i].pay[z])
      n.right += Number(mark === guess)
      n[!z ? 'sky' : 'garden']++
      n.novel += novel
      n.paid += pay
    }
  })
  return n
}
function margin(rows) {
  return rows.reduce((m, [a, z]) => m + (a === 'read' ? 1 - 2 * z : 0), 0)
}
function validate(p) {
  const [x, y] = p.intake
  assert.deepEqual(x.slice(16), y.slice(16))
  assert.deepEqual(
    x.map(([z, , ...r]) => [z, ...r]),
    y.map(([z, , ...r]) => [z, ...r]),
  )
  for (const b of p.intake)
    for (const zone of [0, 1]) {
      const rows = b.filter((r) => r[0] === zone)
      assert.equal(rows.length, 12)
      for (const i of [1, 2, 3])
        assert.equal(
          rows.reduce((m, r) => m + r[i], 0),
          6,
        )
    }
  for (const mode of modes) {
    const [a, b] = p.traces[mode]
    for (const t of [a, b]) {
      assert.deepEqual(t.same, t.raw)
      assert.deepEqual(t.same, t.rebuild)
      for (const k of ['free', ...forks]) assert.equal(t[k].length, 32)
    }
    if (mode !== 'D') {
      // Predictions may differ even though selections cannot.
      const choices = (rows) => rows.map((r) => r.slice(0, 4))
      for (const k of ['free', ...forks]) assert.deepEqual(choices(a[k]), choices(b[k]))
    }
  }
}
const total = (values) => values.reduce((a, b) => a + b, 0)
const mean = (values) => (values.length ? total(values) / values.length : null)
const rate = (n) => (n.read ? n.right / n.read : null)
const diff = (x) => ({
  mean: mean(x),
  positive: x.filter((v) => v > 0).length,
  zero: x.filter((v) => v === 0).length,
  values: x,
})
function window(data, mode, key, lo, hi) {
  const sums = {},
    margins = [],
    rates = []
  for (const p of data) {
    const frames = (key === 'free' ? p.free : p.transfer).slice(lo, hi).map((f) => ({
      ...f,
      flash: key === 'quiet' ? null : f.flash,
      marks: key === 'reverse' ? f.marks.map((a) => a.map((x) => 1 - x)) : f.marks,
    }))
    const sides = p.traces[mode].map((t) => t[key].slice(lo, hi))
    const m = sides.map(margin)
    margins.push((m[0] - m[1]) / (2 * (hi - lo)))
    const both = {}
    for (const rows of sides) {
      for (const [name, v] of Object.entries(count(rows, frames))) both[name] = (both[name] ?? 0) + v
    }
    rates.push(rate(both))
    for (const [name, v] of Object.entries(both)) sums[name] = (sums[name] ?? 0) + v
  }
  return { h: diff(margins), sums, accuracy: rate(sums), rates }
}
function change(first, last) {
  const deltas = last.rates.flatMap((x, i) =>
    x === null || first.rates[i] === null ? [] : [x - first.rates[i]],
  )
  return {
    eligible: deltas.length,
    improved: deltas.filter((x) => x > 0).length,
    tied: deltas.filter((x) => x === 0).length,
    pairedMean: mean(deltas),
    early: first.rates.filter((x) => x !== null).length,
    late: last.rates.filter((x) => x !== null).length,
  }
}
export function analyse(data) {
  data.forEach(validate)
  const report = { seeds: data.map((p) => p.seed), groups: {} }
  for (const mode of modes) {
    const m = (report.groups[mode] = {})
    for (const k of ['free', ...forks]) m[k] = window(data, mode, k, 0, 32)
    for (const k of ['free', 'same', 'reverse']) {
      m[k + 'Early'] = window(data, mode, k, 0, 16)
      m[k + 'Late'] = window(data, mode, k, 16, 32)
      m[k + 'Change'] = change(m[k + 'Early'], m[k + 'Late'])
    }
    for (const k of forks) m[k + 'Start'] = window(data, mode, k, 0, 8)
    m.swapEffect = diff(m.sameStart.h.values.map((x, i) => x - m.replaceStart.h.values[i]))
    m.flashDelta = diff(
      data.map((p) =>
        total(
          p.traces[mode].map(
            (t) =>
              t.same.filter((r) => r[0] === 'read').length -
              t.quiet.filter((r) => r[0] === 'read').length,
          ),
        ),
      ),
    )
  }
  const { D, C } = report.groups
  const passes = (k) => D[k].h.mean >= 0.05 && D[k].h.positive >= 16 && D[k].h.mean - C[k].h.mean >= 0.05
  report.criteria = {
    late: passes('freeLate'),
    transfer: passes('sameStart'),
    reconstruction: D.swapEffect.mean >= 0.05 && D.swapEffect.positive >= 16,
    revision:
      D.reverseChange.early >= 20 &&
      D.reverseChange.late >= 20 &&
      D.reverseLate.accuracy > 0.5 &&
      D.reverseLate.accuracy - D.reverseEarly.accuracy >= 0.1,
  }
  return report
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2]
  if (!['study', 'verify'].includes(command)) throw Error('use study (new files only) or verify')
  const worlds = seeds.map(pair)
  const report = analyse(worlds)
  for (const [file, content] of [
    ['interest-raw.json', '[\n' + worlds.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n'],
    ['interest-score.json', JSON.stringify(report, null, 2) + '\n'],
  ]) {
    const url = new URL('./results/' + file, import.meta.url)
    if (command === 'study') writeFileSync(url, content, { flag: 'wx' })
    else assert.ok(readFileSync(url, 'utf8') === content, file + ' replay mismatch')
  }
  console.log(command, worlds.length, 'paired seeds', report.criteria)
}
