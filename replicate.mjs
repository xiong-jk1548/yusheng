// Consecutive sensitivity seeds, separate from the demonstration and its examples.
// Each episode, not each repeated task, is the paired unit.
import { writeFileSync, mkdirSync } from 'node:fs'
import { arms, deck, episodeRun } from './src/review.mjs'
import { measure } from './src/review-study.mjs'

const paired = { wins: 0, losses: 0, ties: 0 }
const all = Object.fromEntries(arms.map((k) => [k, []]))
const perSeed = []
for (let seed = 43; seed <= 52; seed++) {
  const runs = Object.fromEntries(arms.map((k) => [k, []]))
  for (const w of deck(seed)) {
    for (const arm of arms) runs[arm].push(await episodeRun(w, arm))
    const points = (r) => r.rows.filter((x) => x.correct).length
    const delta = points(runs.adaptive.at(-1)) - points(runs.fixed.at(-1))
    paired[delta > 0 ? 'wins' : delta < 0 ? 'losses' : 'ties']++
  }
  const row = { seed }
  for (const arm of arms) {
    all[arm].push(...runs[arm])
    const { hits, checks, byScene } = measure(runs[arm])
    row[arm] = { hits, checks, drift: byScene.drift.hits }
  }
  perSeed.push(row)
}
const aggregate = Object.fromEntries(arms.map((k) => [k, measure(all[k])]))
mkdirSync('.lab/review', { recursive: true })
writeFileSync(
  '.lab/review/sensitivity.json',
  JSON.stringify({ perSeed, paired, aggregate }, null, 2) + '\n',
)
console.table(
  perSeed.map(({ seed, adaptive: a, fixed: f }) => ({
    seed,
    adaptive: a.hits,
    fixed: f.hits,
    driftDelta: a.drift - f.drift,
  })),
)
console.log(paired)
console.table(
  Object.entries(aggregate).map(([arm, v]) => ({
    arm,
    hits: v.hits,
    checks: v.checks,
    drift: v.byScene.drift.hits,
    utility: v.utility,
  })),
)
