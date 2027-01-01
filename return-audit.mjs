// Post hoc read-only audit of the pre-run truth table, no simulator imports.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const raw = JSON.parse(readFileSync(new URL('./results/return-raw.json', import.meta.url)))
function pattern(rows, id) {
  const bits = rows
    .filter((r) => r.filter === id)
    .sort((a, b) => a.sample - b.sample)
    .map((r) => r.light ^ r.mark)
  assert.equal(bits.length, 4)
  return bits.map((b) => Number(b !== bits[0])).join('')
}
// Inputs use only an unsettled filter ID, public calibration and local conditions.
// Neither the sign nor the subjective probability is read.
function lookup(rows, id, photos, offers, task) {
  const fallback = task ? 'sort' : 'rest'
  if (id === null) return fallback
  const match = offers.map((o) => pattern(rows, o.filter) === pattern(rows, id))
  assert.equal(match.filter(Boolean).length, 1)
  const site = match.indexOf(true)
  const weak = photos.find((p) => p.filter === id).accuracy === 5 / 8
  const clear = offers[site].accuracy === 7 / 8
  return (task ? weak && clear : weak || clear) ? site : fallback
}
let choices = 0,
  sameAnswers = 0,
  differentProbabilities = 0,
  extraScans = 0,
  transplants = 0
for (const w of raw) {
  for (const run of w.runs.filter((x) => x.rule === 'P')) {
    const get = (rule, who, treatment) =>
      w.runs.find(
        (x) => x.rule === rule && x.who === who && x.treatment === treatment && x.mirror === run.mirror,
      ).ledger
    if (run.treatment === 'exchange') {
      const donor = get('P', 1 - run.who, 'original')
      assert.deepEqual(donor, run.ledger)
      transplants += donor.length
    }
    const bookmarks = get('B', run.who, run.treatment)
    run.ledger.forEach((x, i) => {
      const f = w.frames[i],
        t = w.trials[i]
      const id =
        { original: f.authors[run.who].filter, exchange: f.authors[1 - run.who].filter }[
          run.treatment
        ] ?? null
      const offers = [0, 1].map((z) => t.signals[z ^ run.mirror].option)
      assert.equal(lookup(w.rows, id, f.photos, offers, f.task), x.action)
      assert.equal(x.inverted, x.action)
      choices++
      if (run.treatment === 'original') {
        const b = bookmarks[i]
        assert.equal(x.after.answer, b.after.answer)
        sameAnswers++
        if (x.after.p !== b.after.p) differentProbabilities++
        if (b.action !== x.action) {
          assert.ok(typeof b.action === 'number' && typeof x.action === 'string')
          extraScans++
        }
      }
    })
  }
}
assert.equal(choices, 24 * 32 * 4)
console.log({ choices, transplants, sameAnswers, differentProbabilities, extraScans })
