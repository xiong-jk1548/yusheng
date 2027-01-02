// Descriptive breakdown only. No additional simulations or adoption criteria.
import social from '../../results/rank/social.json' with { type: 'json' }
import probes from '../../results/rank/probes.json' with { type: 'json' }
import assert from 'node:assert/strict'
let branches = 0
for (const { cells } of probes) {
  assert.equal(cells.length, 15)
  for (const { bands, x } of cells) {
    assert.equal(bands.length, 8)
    for (const b of bands) {
      assert.equal(b.runs.length, x.menu.length)
      branches += b.runs.length
      for (const [i, [, , seq]] of b.runs.entries()) assert.equal(seq[0], 'a:' + x.menu[i])
    }
  }
}
console.log('evaluated branches', branches)
for (const [mode, data] of Object.entries(Object.groupBy(social, (r) => r.mode))) {
  const totals = {
    opportunities: 0,
    waitOnly: 0,
    waitBloom: 0,
    jobs: 0,
    sixWait: 0,
    empty: 0,
    blooms: 0,
  }
  for (const { rows } of data)
    for (const [, , , y, , steps] of rows.slice(50)) {
      const a = steps.filter((s) => s[0] === 'a')
      totals.blooms += y
      totals.sixWait += Number(steps.every((s) => s[1] === 'wait'))
      totals.empty += Number(steps.every((s) => !s[3]))
      if (!a.length) continue
      totals.opportunities++
      totals.jobs += a.filter((s) => s[3]).length
      if (a.every((s) => s[1] === 'wait')) {
        totals.waitOnly++
        totals.waitBloom += y
      }
    }
  console.log(mode, totals)
}
