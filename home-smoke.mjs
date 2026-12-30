// Two tiny paired smoke checks. No model, no inference about a real household.
import { createHome, apply, replay } from './src/nursery.mjs'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
function run(seed, mode) {
  const ids = ['nova', 'iris', 'sol', 'echo']
  const s = createHome({ ids, mode, seed, turns: 240, messages: 80 })
  const history = []
  for (let i = 0; i < 60; i++) {
    apply(s, { op: 'step', steps: 1, id: ids[0] })
    if (i === 11 || i === 23 || i === 35 || i === 47)
      for (const id of ids) if (['mentor', 'combined'].includes(mode)) apply(s, { op: 'mentor', id })
    history.push(...ids.map((id) => s.agents[id].action))
  }
  const events = Object.values(s.agents).flatMap((a) => a.events)
  const receipts = events.filter((e) => e.kind === 'feedback' && e.status === 'success')
  const first = receipts.filter((e) => e.time <= 36 * 60).length
  return {
    mode,
    first,
    after: receipts.length - first,
    total: receipts.length,
    turns: s.usage.turns,
    deliveries: s.usage.messages,
    guides: s.usage.guides,
    calls: s.usage.calls,
    trace: replay(s).digest,
    history,
  }
}
const study = [42, 107].map((seed) => {
  const data = ['fixed', 'solo', 'inbox', 'social', 'mentor', 'combined'].map((m) => run(seed, m))
  const rows = data.map(({ history, ...v }) => ({
    ...v,
    changedVsSolo: history.filter((a, i) => a !== data[1].history[i]).length,
  }))
  return { seed, rows }
})
if (process.argv.includes('--verify')) {
  if (
    !isDeepStrictEqual(
      study,
      JSON.parse(readFileSync(new URL('./results/home-smoke.json', import.meta.url))),
    )
  )
    throw Error('回放不一致')
  console.log('轻代理两组冒烟检查通过')
} else console.log(JSON.stringify(study, null, 2))
