import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { learner } from '../factor/model.mjs'
import { block } from '../spill/model.mjs'
export function seal(name, rows) {
  const path = new URL('../../results/fork/' + name + '.json', import.meta.url)
  const data = '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (process.argv[2] === 'study') writeFileSync(path, data, { flag: 'wx' })
  else assert.ok(readFileSync(path, 'utf8') === data, name)
}
// All copies have the same feature space and receive the complete personal prefix.
export function fork(mode, history) {
  const models = new Map()
  const key = c => 'RP'.includes(mode) ? block(c, mode === 'P') : 'all'
  for (let i = 0; i < 10; i++) {
    const k = key('pot-' + i%5 + '-' + Math.floor(i/5) + '-heat-free')
    if (models.has(k)) continue
    const model = learner('LO')
    for (const row of history) model.update(...row)
    models.set(k, model)
  }
  return {
    predict: (c,m) => models.get(key(c)).predict(c,m),
    update: (c,...args) => { if (mode !== 'F') models.get(key(c)).update(c,...args) },
  }
}
