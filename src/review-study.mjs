import { createHash } from 'node:crypto'
import { deck, arms, scenes, episodeRun, settings } from './review.mjs'
export const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')

export function measure(runs) {
  const all = runs.flatMap((s) => s.rows)
  const calls = runs.reduce((n, x) => n + x.calls, 0)
  function tally(rows) {
    return {
      hits: rows.filter((r) => r.correct).length,
      total: rows.length,
      checks: rows.filter((r) => r.reading).length,
    }
  }
  const byScene = Object.fromEntries(
    scenes.map((k) => [k, tally(runs.filter((s) => s.scene === k).flatMap((s) => s.rows))]),
  )
  const { hits, total, checks } = tally(all)
  const utility = hits - checks * settings.penalty
  const changes = runs.filter((s) => s.change !== null)
  const delays = changes.map((s) => {
    const held = s.rows.slice(s.change - 1)
    const n = held.findIndex((r, i) => r.correct && held[i + 1]?.correct)
    return { corrected: n >= 0, delay: n < 0 ? held.length : n }
  })
  const exposures = runs
    .filter((s) => s.scene === 'echo')
    .flatMap((s) => s.rows.filter((r) => r.chain.length))
  const credits = checks * settings.price
  return {
    hits,
    total,
    checks,
    credits,
    seconds: checks * settings.seconds,
    calls,
    tokens: calls * 64,
    utility,
    efficiency: Math.round((10000 * utility) / calls) / 100,
    byScene,
    stableWaste: byScene.stable.checks * settings.price,
    wrongReadings: all.filter((r) => r.reading && r.reading !== r.truth).length,
    wrongSpread: exposures.filter((r) => r.choice === r.roots.find((e) => e.source === 'rumor').value)
      .length,
    exposed: exposures.length,
    changes: changes.length,
    corrected: delays.filter((d) => d.corrected).length,
    delay: delays.length
      ? Math.round((1000 * delays.reduce((n, r) => n + r.delay, 0)) / delays.length) / 1000
      : null,
  }
}

export async function study(seed = 42, save = () => {}) {
  const worlds = deck(seed)
  const stats = {},
    hashes = {},
    examples = []
  for (const arm of arms) {
    const runs = []
    for (const w of worlds) runs.push(await episodeRun(w, arm))
    stats[arm] = measure(runs)
    hashes[arm] = hash(runs)
    save(arm, runs)
    function pick(title, scene, predicate) {
      const r = runs.find((s) => s.scene === scene && s.rows.some(predicate))
      if (r) examples.push({ title, ...r })
    }
    if (arm === 'adaptive') {
      pick('观察后改变选择', 'reversal', (r) => r.reading && r.retired && r.correct)
      pick('传感器误导', 'reversal', (r) => r.reading && r.reading !== r.truth)
      pick('虚假警报', 'noise', (r) => r.reading === r.prior)
      pick('同源传言未采纳', 'echo', (r) => r.conflict && !r.reading && r.correct)
      pick('渐变中的判断', 'drift', (r) => r.reading)
    }
    if (arm === 'naive') pick('循环引用造成误判', 'echo', (r) => !!r.retired && !r.correct)
    if (arm === 'fixed') pick('稳定时仍扣费', 'stable', (r) => r.reading)
    if (arm === 'never') pick('没有复核机会', 'reversal', (r) => !r.correct)
  }
  if (seed === 42)
    examples.push({
      title: '人工撤销与恢复（不计分）',
      ...(await episodeRun(worlds[5], 'adaptive', undefined, undefined, true)),
    })
  // Positive example first, while preserving all counterexamples.
  examples.sort((x, y) => Number(y.arm === 'adaptive') - Number(x.arm === 'adaptive'))
  return {
    protocol: '2.1',
    model: 'offline rules',
    seed,
    trials: worlds.length,
    settings,
    deckHash: hash(worlds),
    arms: stats,
    hashes,
    examples,
  }
}
