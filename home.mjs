import { parseArgs } from 'node:util'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { session, listen, localServer } from './src/nursery-local.mjs'
import { digest, inspect, replay, viewHome } from './src/nursery.mjs'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    'dir port id seed ids mode steps speed turns messages n to model'
      .split(' ')
      .map((k) => [k, { type: 'string' }]),
  ),
})
const dir = o.dir ?? '.lab/home',
  cmd = positionals[0] ?? 'web'
const print = (x) => console.log(JSON.stringify(x, null, 2))
function main() {
  if (['brief', 'entry', 'replay', 'status'].includes(cmd)) {
    const s = JSON.parse(readFileSync(join(dir, 'nursery-v1', 'state.json'), 'utf8'))
    if (s.domain !== 'nursery-1') throw Error('实验目录不符')
    if (cmd === 'replay') return print(replay(s))
    if (!o.id) throw Error('需要 --id')
    return print(
      cmd === 'brief'
        ? digest(s, o.id)
        : cmd === 'entry'
          ? inspect(s, o.id, Number(o.n))
          : viewHome(s, o.id),
    )
  }
  return write()
}
async function write() {
  const web = cmd === 'web'
  if (!web && cmd !== 'run' && !existsSync(join(dir, 'nursery-v1', 'state.json')))
    throw Error('请先启动实验')
  const options = {
    ids: o.ids?.split(','),
    mode: o.mode,
    host: web || cmd === 'run' ? false : undefined,
  }
  for (const key of ['seed', 'turns', 'messages'])
    if (o[key] !== undefined) options[key] = Number(o[key])
  const db = session(dir, options, web ? 12 : 0)
  if (web) return listen(db, localServer(db), Number(o.port ?? 4184))
  try {
    const id = o.id
    if (cmd === 'run') {
      const steps = Number(o.steps ?? 1),
        speed = Number(o.speed ?? 0)
      if (
        !Number.isSafeInteger(steps) ||
        steps < 1 ||
        steps > 10000 ||
        !Number.isFinite(speed) ||
        speed < 0 ||
        (speed > 0 && speed < 0.001)
      )
        throw Error('轮数或倍率无效')
      let stop = false
      const controller = new AbortController()
      function interrupt() {
        stop = true
        controller.abort()
      }
      process.once('SIGINT', interrupt)
      process.once('SIGTERM', interrupt)
      for (let i = 0; i < steps && !stop; ) {
        if (speed) await wait(60000 / speed, null, { signal: controller.signal }).catch(() => {})
        if (stop) break
        const n = speed ? 1 : Math.min(steps - i, 50)
        db.command({ id: db.view().id, op: 'step', steps: n })
        i += n
      }
      return print(db.replay())
    }
    if (
      ['pause', 'resume', 'snapshot', 'restore', 'undo', 'mentor', 'manual', 'letter', 'send'].includes(
        cmd,
      )
    ) {
      const c = { op: cmd }
      if (['manual', 'letter', 'send', 'undo', 'mentor'].includes(cmd)) {
        if (!id) throw Error('需要 --id')
        c.id = id
        if (cmd === 'manual') {
          c.proposal = JSON.parse(readFileSync(0, 'utf8'))
          if (o.model !== undefined) c.model = o.model
        }
        if (cmd === 'letter' || cmd === 'send') {
          c.text = readFileSync(0, 'utf8')
          c.to = o.to
          if (cmd === 'letter') c.model = o.model
        }
      }
      const result = db.command(c)
      return print(result ?? { ok: true })
    }
    throw Error('用法见 docs/nursery.md')
  } finally {
    db.close()
  }
}
try {
  await main()
} catch (e) {
  console.error(e instanceof SyntaxError ? 'JSON 格式错误' : e.message)
  process.exitCode = 1
}
