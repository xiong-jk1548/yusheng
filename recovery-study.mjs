import { study } from './src/recovery.mjs'
import { writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const cmd = process.argv[2]
assert.ok(['study', 'verify'].includes(cmd))
const { report, raw } = study(
  JSON.parse(readFileSync(new URL('./results/applicability-traces.json', import.meta.url))).filter(
    (x) => x.world === 'keep',
  ),
)
for (const [name, data] of [
  ['recovery', JSON.stringify(report, null, 2)],
  ['recovery-traces', '[\n' + raw.map((t) => JSON.stringify(t)).join(',\n') + '\n]'],
]) {
  const file = new URL('./results/' + name + '.json', import.meta.url)
  if (cmd === 'study') writeFileSync(file, data + '\n', { flag: 'wx' })
  else assert.ok(readFileSync(file, 'utf8') === data + '\n', name + ' mismatch')
}
console.log(cmd, report.criteria)
