import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { hash } from './src/review-study.mjs'
import { escapeStudy } from './src/escape.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { dir: { type: 'string' } },
})
const cmd = positionals[0] ?? 'demo'
if (positionals.length > 1 || !['demo', 'study', 'replay'].includes(cmd))
  throw Error('仅支持 demo、study 或 replay')
const dir = values.dir ?? (cmd === 'demo' ? '.lab/escape-demo' : '.lab/escape')
if (cmd !== 'replay') mkdirSync(dir, { recursive: true, mode: 0o700 })
const report = escapeStudy(cmd === 'demo' ? [7] : undefined, (raw) => {
  const file = join(dir, [raw.seed, raw.history, raw.direction].join('-') + '.json.gz')
  if (cmd !== 'replay') writeFileSync(file, gzipSync(JSON.stringify(raw)), { mode: 0o600 })
  else if (values.dir && hash(JSON.parse(gunzipSync(readFileSync(file)))) !== hash(raw))
    throw Error('轨迹失配 ' + file)
})
if (cmd === 'replay') {
  const compare = (file) => {
    if (!isDeepStrictEqual(report, JSON.parse(readFileSync(file))))
      throw Error('双向实验报告与轨迹不一致')
  }
  compare(new URL('./results/escape.json', import.meta.url))
  if (values.dir) compare(join(dir, 'report.json'))
  console.log('双向实验重放通过', report.seeds.length, '个配对种子')
} else {
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  for (const c of report.cells) console.log(c.history, c.direction, c.paired, c.totals.D.outcomes)
}
