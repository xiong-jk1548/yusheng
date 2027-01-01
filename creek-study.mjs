import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { newWorld, pulse, due } from './src/shared-home.mjs'
import { createGarden } from './src/garden.mjs'
import { createEco } from './src/ecology.mjs'
import { createCreek } from './src/creek.mjs'
const layout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { x: 0, y: 0, room: 'lounge' }])),
  plan: () => null,
}
const groups = {
  base: {},
  frozen: { learn: false },
  silent: { social: false },
  brief: { short: true },
  dryRun: { returns: false },
}
function run(seed, group) {
  const w = newWorld(['a', 'b', 'c', 'd'], layout, 0)
  w.brain.config.seed = seed
  const g = (w.garden = createGarden({ seed })),
    e = (g.eco = createEco()),
    c = (e.creek = Object.assign(createCreek(), groups[group]))
  const windows = []
  for (let i = 1; i <= 4800; i++) {
    pulse(w, due(w), layout)
    const people = Object.values(c.people)
    assert.equal(
      people.reduce((n, p) => n + p.stone, 0),
      c.stats.found - c.stats.laid,
    )
    assert(people.every((p) => p.stone >= 0 && p.stone <= 3))
    assert(c.stock.every((x) => x >= 0 && x <= 4))
    assert.equal(e.water, 6 + e.totals.filled - e.totals.used)
    assert.equal(
      e.totals.picked - e.totals.eaten,
      Object.values(e.people).reduce((n, p) => n + p.berries, 0),
    )
    assert(e.water >= 0 && e.water <= 6 && c.tagged <= e.water && c.stats.used <= c.stats.added)
    if (i % 2400 === 0)
      windows.push({
        ...c.stats,
        blooms: g.totals.blooms,
        clear: e.totals.clear,
        refill: e.totals.filled - c.stats.added,
        turns: w.prior.turns + w.brain.usage.turns,
        messages: w.prior.messages + w.brain.usage.messages,
      })
  }
  assert.equal(c.t, 600)
  assert.equal(g.cycle, 400)
  assert.equal(w.prior.turns + w.brain.usage.turns, 4800)
  assert.equal(w.brain.usage.calls, 0)
  return { seed, group, half: windows[0], end: windows[1] }
}
const output = []
for (const seed of [42, 43, 44, 45, 46, 47]) for (const group in groups) output.push(run(seed, group))
if (process.argv[2] === 'verify') {
  assert.deepEqual(output, JSON.parse(readFileSync(new URL('./results/creek.json', import.meta.url))))
  console.log('30 runs matched, 144000 scheduled choices')
} else console.log(JSON.stringify(output, null, 2))
