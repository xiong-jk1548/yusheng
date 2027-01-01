// Offline scoring. Use the generator's latent mapping only here, never to select an action.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { simulate, rules, treatments } from './src/return-world.mjs'
const add = (dest, src) => {
  for (const [k, v] of Object.entries(src)) dest[k] = (dest[k] ?? 0) + v
}
function validate(w) {
  assert.equal(w.trials.length, 8)
  assert.equal(w.runs.length, 64)
  assert.equal(new Set(w.runs.map((x) => [x.rule, x.treatment, x.who, x.mirror].join('/'))).size, 64)
  for (const z of [0, 1]) {
    const rows = w.rows.filter((r) => r.site === z)
    assert.equal(rows.length, 12)
    assert.equal(rows.filter((r) => r.pay).length, 6)
    for (const a of [0, 1])
      for (const b of [0, 1]) assert.equal(rows.filter((r) => r.light === a && r.mark === b).length, 3)
  }
  const cells = new Set()
  const { axis, flip } = w.lab
  for (const [i, f] of w.frames.entries()) {
    const t = w.trials[i]
    assert.notEqual(f.authors[0].filter, f.authors[1].filter)
    for (const a of f.authors) {
      const p = f.photos.find((p) => p.filter === a.filter)
      assert.equal(a.answer, p.mark ^ p.light)
      assert.equal(a.p, a.answer ? p.accuracy : 1 - p.accuracy)
    }
    assert.equal(f.photos[0].accuracy, f.photos[1].accuracy)
    assert.deepEqual(f.shelf.map((x) => x.filter).sort(), f.photos.map((x) => x.filter).sort())
    cells.add([f.photos[0].accuracy, t.signals[0].option.accuracy, f.task].join('-'))
    t.signals.forEach((s, k) => {
      const state = (t.type >> k) & 1
      assert.equal(axis[s.question.filter], k)
      assert.equal(axis[s.option.filter], k)
      assert.equal(s.answer, state ^ flip[s.question.filter])
      assert.equal(s.mark, state ^ flip[s.option.filter] ^ s.option.light ^ s.error)
    })
  }
  assert.equal(cells.size, 8)
}
function grade(w, run, i) {
  const { who, mirror, treatment } = run
  const f = w.frames[i],
    t = w.trials[i],
    row = run.ledger[i]
  const own = f.authors[who],
    target = w.lab.axis[own.filter],
    a = t.signals[target]
  const latest = w.lab.axis[f.shelf.at(-1).filter]
  const conflict = Number(latest !== target)
  const scan = Number.isInteger(row.action)
  assert.ok([0, 1, 'rest', 'sort'].includes(row.action))
  const selected = scan ? row.action ^ mirror : null
  const hit = Number(selected === target),
    miss = Number(selected === 1 - target)
  const cost = scan ? 2 : Number(row.action === 'sort')
  assert.equal(row.cost, cost)
  assert.equal(row.energy, row.action === 'rest' ? 10 : 8 - cost)
  const sig = t.signals[selected]
  assert.deepEqual(row.reading, scan ? { ...sig.option, mark: sig.mark } : null)
  const out = {
    n: 1,
    review: Number(scan),
    hit,
    miss,
    recent: Number(selected === latest),
    conflict,
    conflictNet: conflict * (hit - miss),
    sort: Number(row.action === 'sort'),
    rest: Number(row.action === 'rest'),
    cost,
    flips: Number(row.action !== row.inverted),
  }
  if (treatment === 'deleted') assert.equal(row.after, null)
  else if (treatment === 'resolved') assert.deepEqual(row.after, { p: a.answer, answer: a.answer })
  else {
    const k = treatment === 'exchange' ? 1 - target : target
    const b = f.authors[treatment === 'exchange' ? 1 - who : who]
    const truth = t.signals[k].answer
    let p = b.p
    if (selected === k) {
      // Independent odds calculation from the hidden error, rather than the visible calibration table.
      const acc = sig.option.accuracy
      const likelihood = truth ^ sig.error ? acc : 1 - acc
      p = 1 / (1 + (((1 - p) / p) * (1 - likelihood)) / likelihood)
    }
    assert.ok(Math.abs(row.after.p - p) < 1e-12)
    assert.equal(row.after.answer, Math.abs(p - 0.5) < 1e-12 ? b.answer : Number(p > 0.5))
    if (treatment === 'original') {
      const was = b.answer === truth,
        ok = row.after.answer === truth
      Object.assign(out, {
        before: Number(was),
        correct: Number(ok),
        fixed: Number(ok && !was),
        harmed: Number(was && !ok),
        loss0: (b.p - truth) ** 2,
        loss: (row.after.p - truth) ** 2,
      })
    }
  }
  return out
}
const h = (x) => (x.hit - x.miss) / x.n
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length
function delta(values) {
  const positive = values.filter((x) => x > 1e-12).length,
    negative = values.filter((x) => x < -1e-12).length
  return { mean: mean(values), positive, negative, tied: values.length - positive - negative, values }
}
export function analyse(worlds) {
  const totals = {},
    strata = {}
  const bySeed = worlds.map((w) => {
    validate(w)
    const data = {}
    for (const r of w.runs) {
      assert.equal(r.steps, 32)
      assert.equal(r.ledger.length, 8)
      const name = r.rule + '/' + r.treatment
      const sample = {}
      for (let i = 0; i < 8; i++) {
        const out = grade(w, r, i)
        add(sample, out)
        if (r.treatment === 'original') {
          const f = w.frames[i],
            k = w.lab.axis[f.authors[r.who].filter]
          const key = [r.rule, f.photos[0].accuracy, w.trials[i].signals[k].option.accuracy].join('/')
          add((strata[key] ??= {}), out)
        }
      }
      assert.equal(r.spent, 64 + sample.cost)
      assert.equal(r.restored, 48 + sample.rest * 2)
      assert.equal(10 + r.refill + r.restored - r.spent, r.ledger.at(-1).energy)
      add((data[name] ??= {}), sample)
      add((totals[name] ??= {}), sample)
    }
    for (const m of rules)
      for (const t of treatments) {
        const s = data[m + '/' + t]
        assert.equal(s.n, 32)
        assert.equal(s.conflict, 16)
        assert.equal(s.review + s.rest + s.sort, 32)
      }
    return { seed: w.seed, data }
  })
  const changes = {}
  for (const name of ['P/exchange', 'R/original', 'B/original']) {
    changes[name] = delta(bySeed.map(({ data: d }) => h(d['P/original']) - h(d[name])))
  }
  const gain = {}
  for (const k of ['before', 'R', 'B']) {
    const s = delta(
      bySeed.map(({ data: d }) => {
        const base = d['P/original']
        return ((k === 'before' ? base.loss0 : d[k + '/original'].loss) - base.loss) / base.n
      }),
    )
    gain[k] = { ...s, pass: s.mean >= 0.01 && s.positive >= 16 }
  }
  const p = totals['P/original']
  const response =
    h(p) >= 0.25 &&
    h(totals['P/exchange']) <= -0.25 &&
    h(totals['P/deleted']) === 0 &&
    h(totals['P/resolved']) === 0 &&
    p.conflictNet / p.conflict >= 0.25 &&
    changes['P/exchange'].positive >= 16 &&
    changes['R/original'].positive >= 16
  return {
    criteria: { response, benefit: gain.before.pass && gain.R.pass, beyondList: gain.B.pass },
    changes,
    gain,
    totals,
    strata,
    bySeed,
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2]
  if (!['study', 'verify'].includes(mode)) throw Error('study (new files only) or verify')
  function save(key, text) {
    const url = new URL('./results/return-' + key + '.json', import.meta.url)
    if (mode === 'study') writeFileSync(url, text, { flag: 'wx' })
    else assert.ok(readFileSync(url, 'utf8') === text, 'different ' + key)
  }
  const worlds = Array.from({ length: 24 }, (_, i) => simulate(70301 + i))
  save('raw', '[\n' + worlds.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n')
  const report = analyse(worlds)
  save('score', JSON.stringify(report, null, 2) + '\n')
  console.log(mode, worlds.length, report.criteria)
}
