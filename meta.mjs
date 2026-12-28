import { parseArgs, isDeepStrictEqual } from 'node:util'
import { gzipSync, gunzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateStudy, trace } from './src/meta-study.mjs'
import { heldSeeds } from './src/meta.mjs'
import { hash } from './src/review-study.mjs'
import { live } from './src/meta-live.mjs'

const json = (x) => JSON.stringify(x, null, 2) + '\n'
const baseline = new URL('./results/meta.json', import.meta.url)
async function main() {
  const { positionals, values: o } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      ['dir', 'seed', 'history', 'model', 'cost'].map((k) => [k, { type: 'string' }]),
    ),
  })
  const cmd = positionals[0] ?? 'demo'
  const allowed = {
    demo: ['dir'],
    study: ['dir'],
    replay: ['dir'],
    trace: ['seed', 'history'],
    live: Object.keys(o),
    actions: Object.keys(o),
  }
  if (
    positionals.length > 1 ||
    !Object.hasOwn(allowed, cmd) ||
    Object.keys(o).some((k) => !allowed[cmd].includes(k))
  )
    throw Error('用法见 docs/meta.md')
  if (cmd === 'live' || cmd === 'actions') return console.log(json(await live(o, cmd === 'actions')))
  if (cmd === 'trace') {
    const report = JSON.parse(readFileSync(baseline))
    const t = trace(report, Number(o.seed ?? 2201), o.history ?? 'rumor')
    return console.log(json(t))
  }
  const dir = o.dir ?? (cmd === 'demo' ? '.lab/meta-demo' : '.lab/meta')
  if (cmd !== 'replay') mkdirSync(dir, { recursive: true, mode: 0o700 })
  const report = evaluateStudy(cmd === 'demo' ? [7] : heldSeeds, (raw) => {
    const file = join(dir, raw.seed + '-' + raw.history + '.json.gz')
    if (cmd !== 'replay') writeFileSync(file, gzipSync(JSON.stringify(raw)), { mode: 0o600 })
    else if (o.dir && hash(JSON.parse(gunzipSync(readFileSync(file)))) !== hash(raw))
      throw Error('轨迹失配 ' + file)
  })
  if (cmd === 'replay') {
    if (!isDeepStrictEqual(report, JSON.parse(readFileSync(baseline))))
      throw Error('V2.2 已提交报告与重放不一致')
    if (o.dir && !isDeepStrictEqual(report, JSON.parse(readFileSync(join(dir, 'report.json')))))
      throw Error('本地报告不一致')
    return console.log('V2.2 重放通过', report.cases.length, '条历史，每条六组')
  }
  writeFileSync(join(dir, 'report.json'), json(report))
  console.table(
    Object.entries(report.totals).map(
      ([group, { hits, total, checks, utility, per100, stableLoss, delay, belowLegacy }]) => ({
        group,
        hits,
        total,
        checks,
        utility,
        per100,
        stableLoss,
        delay,
        belowLegacy,
      }),
    ),
  )
  console.log(report.primary, report.totals.meta.outcomes, dir)
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
