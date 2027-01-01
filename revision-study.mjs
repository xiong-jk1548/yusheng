import { study } from './src/revision.mjs'
import { writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const cmd = process.argv[2]
assert.ok(['study', 'verify'].includes(cmd))
const { summary, traces } = study()
for (const [name, data] of [
  ['revision', JSON.stringify(summary, null, 2)],
  ['revision-traces', '[\n' + traces.map((t) => JSON.stringify(t)).join(',\n') + '\n]'],
]) {
  const file = new URL('./results/' + name + '.json', import.meta.url)
  if (cmd === 'study') writeFileSync(file, data + '\n', { flag: 'wx' })
  else assert.ok(readFileSync(file, 'utf8') === data + '\n', name + ' mismatch')
}
for (const [key, value] of Object.entries(summary)) console.log(cmd, key, value.criteria)
