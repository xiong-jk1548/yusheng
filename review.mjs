import { parseArgs, isDeepStrictEqual } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { deck, episodeRun, arms } from './src/review.mjs'
import { study, hash } from './src/review-study.mjs'
import { remoteReviewer } from './src/review-remote.mjs'

const options = Object.fromEntries(
  'seed dir episode model arm calls tokens cost'.split(' ').map((k) => [k, { type: 'string' }]),
)
const json = (x) => JSON.stringify(x, null, 2) + '\n'
async function main() {
  const { values: o, positionals } = parseArgs({ options, allowPositionals: true })
  const cmd = positionals[0] ?? 'study'
  const seed = Number(o.seed ?? 42)
  const episode = Number(o.episode ?? 5)
  const arm = o.arm ?? 'adaptive'
  const keys = {
    audit: [],
    study: ['dir', 'seed'],
    replay: ['dir', 'seed'],
    show: ['seed', 'episode', 'arm'],
    live: Object.keys(options),
  }
  if (
    !Object.hasOwn(keys, cmd) ||
    positionals.length > 1 ||
    Object.keys(o).some((k) => !keys[cmd].includes(k))
  )
    throw Error('用法见 docs/review.md，离线用 study、show、replay，HTTP 仅限 live')
  if (cmd === 'audit' || cmd === 'show' || cmd === 'live') {
    const w = deck(seed)[episode]
    if (!w || !Number.isInteger(episode) || !arms.includes(arm)) throw Error('场次为 0–59，需有效实验组')
    if (cmd === 'show' || cmd === 'audit') {
      const s = await episodeRun(w, arm, undefined, undefined, cmd === 'audit')
      if (cmd === 'audit') console.log(json(s.rows.flatMap((r) => r.versions)))
      console.log({ seed, arm, episode, scene: s.scene })
      return console.table(
        s.rows.map(
          ({ round, prior, cue, action, reading, retired, active, choice, correct, credits }) => ({
            round,
            prior,
            cue,
            action,
            reading,
            retired,
            active,
            choice,
            correct,
            credits,
          }),
        ),
      )
    }
    if (!o.dir || arm === 'naive') throw Error('live 需全新 --dir 与 never、fixed 或 adaptive')
    const reviewer = remoteReviewer(o.model, {
      calls: Number(o.calls),
      tokens: Number(o.tokens),
      cost: Number(o.cost),
    })
    mkdirSync(dirname(o.dir), { recursive: true })
    mkdirSync(o.dir, { mode: 0o700 })
    const log = (data) =>
      appendFileSync(join(o.dir, 'live.jsonl'), JSON.stringify(data) + '\n', {
        mode: 0o600,
        flush: true,
      })
    const metadata = {
      seed,
      episode,
      arm,
      worldHash: hash(w),
      model: o.model,
      limits: reviewer.limits,
      maxOutput: Number(process.env.YUSHENG_MAX_TOKENS ?? 512),
      temperature: 0,
      inputPrice: Number(process.env.YUSHENG_INPUT_USD_PER_M),
      outputPrice: Number(process.env.YUSHENG_OUTPUT_USD_PER_M),
    }
    log({ start: metadata })
    try {
      const run = await episodeRun(
        w,
        arm,
        async (ctx) => {
          log({ pending: ctx.round, stage: ctx.stage, usage: reviewer.usage })
          const d = await reviewer.decide(ctx)
          log({ decision: d, usage: reviewer.usage })
          return d
        },
        (row) => log({ row }),
      )
      const summary = {
        complete: true,
        hits: run.rows.filter((r) => r.correct).length,
        total: run.rows.length,
        credits: run.rows.reduce((n, r) => n + r.credits, 0),
        usage: reviewer.usage,
      }
      log(summary)
      console.log(json(summary))
    } catch (e) {
      log({ complete: false, usage: reviewer.usage })
      throw e
    }
    return
  }
  const dir = o.dir ?? '.lab/review'
  if (cmd === 'study') mkdirSync(dir, { recursive: true, mode: 0o700 })
  const report = await study(seed, (arm, runs) => {
    if (cmd === 'study') writeFileSync(join(dir, arm + '.json'), json(runs))
    else if (o.dir && hash(JSON.parse(readFileSync(join(dir, arm + '.json')))) !== hash(runs))
      throw Error(arm + ' 轨迹不一致')
  })
  if (cmd === 'replay') {
    const path = o.dir ? join(dir, 'report.json') : new URL('./results/review.json', import.meta.url)
    if (!isDeepStrictEqual(report, JSON.parse(readFileSync(path))))
      throw Error('V2.1 报告或轨迹摘要不一致')
    return console.log('V2.1 重放通过', report.trials, '个配对场景 × 4 组，种子', seed)
  }
  writeFileSync(join(dir, 'report.json'), json(report))
  console.table(Object.fromEntries(Object.entries(report.arms).map(([k, { byScene, ...v }]) => [k, v])))
  console.log('离线模拟已完成', dir)
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
