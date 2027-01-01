import { parseArgs, isDeepStrictEqual } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { create, log, run, pause, resume, switchModel, undo, resolveModel } from './src/engine.mjs'
import { populate } from './src/scenario.mjs'
import { openStore, recoverLock } from './src/store.mjs'
import { experiments, loadDeck, score } from './src/experiments.mjs'
import { lab } from './src/server.mjs'

const help = `余生 · Node 24+
  npm start                         本机观察实验室
  npm test                          离线测试
  npm run experiments               离线报告与完整轨迹
  npm run replay                    与已提交的基线逐项核验
  node cli.mjs run --steps 12 [--speed 0] [--dir .lab/demo]
  node cli.mjs lab [--port 4179] [--dir .lab/demo]
  node cli.mjs pause|resume|snapshot|restore|status|extend [--days 7]
  node cli.mjs recover-lock --dir .lab/demo --pid N  仅限确认本机写入者已退出后
  node cli.mjs switch --agent a --model mock-r
  node cli.mjs undo --id 62
  node cli.mjs budget --calls 2000 --tokens 200000 --cost 0
  初始化可选 --protocol demo|ablation --seed 42 --mode D --model mock --days 7 --reflect 1 --calls 1000 --tokens 100000 --cost 0
  实验可选 --seed 42 --dir .lab/report，默认输出在 .lab/report
  HTTP 模型仅限 run / switch，配置见 docs/remote.md`
const options = Object.fromEntries(
  'dir pid protocol port steps speed model mode seed days reflect calls tokens cost agent id'
    .split(' ')
    .map((key) => [key, { type: 'string' }]),
)
options.help = { type: 'boolean' }
const fmt = (x) => JSON.stringify(x, null, 2) + '\n'
async function main() {
  const { positionals, values: o } = parseArgs({ options, allowPositionals: true })
  const [cmd] = positionals
  if (o.help || !cmd) return console.log(help)
  if (positionals.length !== 1) throw Error('请只指定一项操作')
  if (cmd === 'recover-lock') {
    if (Object.keys(o).some((k) => !['dir', 'pid'].includes(k))) throw Error('恢复锁仅接受目录和 PID')
    recoverLock(o.dir, o.pid)
    return console.log('已释放本机残留锁，状态未变。请用 status 加载并检查。')
  }
  if (o.pid !== undefined) throw Error('--pid 仅用于 recover-lock')
  const seed = Number(o.seed ?? 42),
    days = Number(o.days ?? 7)
  if (cmd === 'experiments' || cmd === 'replay') {
    if (Object.keys(o).some((k) => !['seed', 'dir'].includes(k)))
      throw Error('离线实验仅接受种子和输出目录')
    const reportDir = o.dir ?? '.lab/report'
    const traces = join(reportDir, 'traces')
    if (cmd === 'experiments') mkdirSync(traces, { recursive: true, mode: 0o700 })
    const report = await experiments(seed, (label, s) => {
      if (cmd === 'experiments') writeFileSync(join(traces, label + '.json'), fmt(s))
    })
    if (cmd === 'experiments') {
      writeFileSync(join(reportDir, 'report.json'), fmt(report))
      return console.log(fmt(report), '输出至', reportDir)
    }
    const baseline = o.dir
      ? join(o.dir, 'report.json')
      : new URL('./results/baseline.json', import.meta.url)
    if (!isDeepStrictEqual(report, JSON.parse(readFileSync(baseline))))
      throw Error('重放结果或轨迹摘要不一致')
    return console.log('离线重放通过，种子', seed, '，轨迹数', Object.keys(report.hashes).length)
  }
  const init = ['lab', 'run'].includes(cmd)
  const limits = Object.fromEntries(
    ['calls', 'tokens', 'cost'].filter((k) => k in o).map((k) => [k, Number(o[k])]),
  )
  const store = openStore(o.dir ?? '.lab/demo')
  let server
  try {
    let s = store.load()
    if (!s) {
      if (!init) throw Error('请先执行 run 或 lab')
      if (cmd === 'lab' && o.model?.startsWith('remote:')) throw Error('HTTP 模型请使用 run')
      resolveModel(o.model ?? 'mock')
      s = create({ seed, mode: o.mode, model: o.model, limits, reflectEvery: Number(o.reflect ?? 1) })
      s.protocol = o.protocol ?? 'demo'
      if (s.protocol === 'ablation') loadDeck(s)
      else if (s.protocol === 'demo') populate(s, days)
      else throw Error('未知实验协议')
      if (cmd === 'lab') await run(s, 10)
      store.save(s)
    } else if (
      init &&
      ['protocol', 'seed', 'model', 'mode', 'calls', 'cost', 'tokens', 'days', 'reflect'].some(
        (k) => k in o,
      )
    ) {
      throw Error('目录已有状态，请省略初始化选项或另选 --dir；可用 switch / budget / extend')
    }
    if (cmd === 'lab') {
      server = lab(s, store)
      server.listen(Number(o.port ?? 4179), '127.0.0.1')
      await once(server, 'listening')
      console.log('余生 · http://127.0.0.1:' + server.address().port)
      const stop = () => server.close()
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      await once(server, 'close')
      return
    }
    if (cmd === 'run') {
      const stop = () => {
        pause(s, 'signal')
        store.save(s)
        if (!s.pending) {
          store.close()
          process.exit(0)
        }
      }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      await run(s, Number(o.steps ?? 1), { speed: Number(o.speed ?? 0), save: store.save })
    } else if (cmd === 'pause') pause(s)
    else if (cmd === 'resume') resume(s)
    else if (cmd === 'snapshot') store.snapshot(s)
    else if (cmd === 'restore') s = store.restore(s)
    else if (cmd === 'extend') {
      if (s.protocol !== 'demo') throw Error('仅演示协议可延长')
      if (s.queue.length) throw Error('请先处理完现有队列')
      populate(s, days)
    } else if (cmd === 'budget') {
      const next = create({ limits: { ...s.limits, ...limits } }).limits
      if (Object.keys(next).some((k) => next[k] < s.usage[k])) throw Error('预算低于已使用的额度')
      log(s, 'lab', 'budget', { before: s.limits, after: next })
      s.limits = next
    } else if (cmd === 'undo') undo(s, Number(o.id))
    else if (cmd === 'switch' && o.model) switchModel(s, o.agent, o.model)
    else if (cmd !== 'status') throw Error(help)
    if (cmd !== 'status') store.save(s)
    const { time, paused, usage, mode, agents } = s
    console.log(
      fmt({
        time,
        mode,
        paused,
        usage,
        agents,
        score: s.protocol === 'ablation' ? score(s) : undefined,
        remaining: s.queue.length,
        last: s.logs.at(-1),
      }),
    )
    if (cmd === 'run' && paused) process.exitCode = 2
  } finally {
    store.close()
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
