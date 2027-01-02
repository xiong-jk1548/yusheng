// Descriptive check from sealed receipts only, without resampling.
import records from '../../results/spill/home.json' with { type: 'json' }
import { seal } from './world.mjs'
const shares = records.map(({seed, mode, rows}) => {
  const fraction = (from, to) => {
    const counts = {a: 0, b: 0, c: 0, d: 0}
    for (const row of rows.slice(from, to))
      for (const [id, , , job] of row[5]) if (job) counts[id]++
    const v = Object.values(counts)
    return Math.max(...v) / v.reduce((a,b) => a + b)
  }
  return {seed, mode, all: fraction(50,200), first: fraction(50,100), second: fraction(100,200)}
})
seal('share', shares)
for (const mode of ['T','L','R','P']) {
  const sample = shares.filter(r => r.mode === mode)
  console.log(mode, ...['all','first','second'].map(k => sample.reduce((a,r) => a + r[k],0)/sample.length))
}
