import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { newWorld } from './src/shared-home.mjs'
import { householdEvents } from './src/nursery.mjs'
import { createGarden, takeGardenTurn } from './src/garden.mjs'
const ids = ['a', 'b', 'c', 'd']
const layout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { x: 0, y: 0, room: 'lounge' }])),
}
const conditions = {
  fixed: { learn: false, social: false, fixed: true },
  random: { learn: false, social: false },
  alone: { single: true, social: false },
  independent: { social: false },
  randomSocial: { learn: false },
  social: {},
  freeze: {},
  noSwitch: { change: false },
}
function run(seed, condition) {
  const w = newWorld(ids, layout, 0),
    s = w.brain
  const g = (w.garden = createGarden({ seed, ...conditions[condition] }))
  const records = []
  let prior = { ...g.totals }
  for (let cycle = 1; cycle <= 200; cycle++) {
    if (condition === 'freeze' && cycle === 101) {
      g.learn = false
      g.frozen = true
      for (const a of Object.values(s.agents)) a.garden.snapshot = structuredClone(a.garden.partners)
    }
    for (let n = 0; n < 6; n++) {
      g.slot = true // run only the task slots, without any animation or attention
      assert(takeGardenTurn(w, s.time, householdEvents, () => {}))
    }
    assert.equal(g.request, null)
    assert.equal(g.last.cycle, cycle)
    assert(g.last.spent <= 18)
    assert.equal(g.totals.asked, g.totals.helped + g.totals.declined + g.totals.expired)
    records.push([
      g.weather,
      g.initial,
      g.delta,
      g.steps.map((r) => r.id + ':' + r.action).join(' '),
      g.last.net,
      ...Object.keys(prior).map((k) => g.totals[k] - prior[k]),
    ])
    prior = { ...g.totals }
  }
  assert.equal(s.usage.turns, 1200)
  assert.equal(s.usage.calls, 0)
  return { seed, condition, records }
}
const runs = [11, 29, 42, 73, 101, 211].flatMap((seed) => {
  const trials = Object.keys(conditions).map((k) => run(seed, k))
  for (const { condition, records } of trials) {
    const size = condition === 'noSwitch' ? 2 : 3
    const env = (rows) => rows.map((r) => r.slice(0, size))
    assert.deepEqual(env(records), env(trials[0].records))
  }
  assert.deepEqual(trials[5].records.slice(0, 100), trials[6].records.slice(0, 100))
  assert.deepEqual(trials[5].records.slice(0, 100), trials[7].records.slice(0, 100))
  return trials
})
const fields = ['weather', 'initial', 'impulse', 'actions', 'net', ...Object.keys(createGarden().totals)]
const windows = [
  [1, 25],
  [76, 100],
  [101, 125],
  [176, 200],
  [1, 100],
  [101, 200],
]
const summary = runs.map(({ condition, seed, records }) => ({
  condition,
  seed,
  windows: windows.map(([first, last]) => {
    const rows = records.slice(first - 1, last)
    return Object.fromEntries(
      fields.slice(4).map((field, i) => [field, rows.reduce((v, r) => v + r[i + 4], 0)]),
    )
  }),
}))
const data = { fields, windows, summary, runs }
if (process.argv[2] === 'verify') {
  assert.deepEqual(data, JSON.parse(readFileSync(new URL('./results/garden.json', import.meta.url))))
  console.log('48 matched trajectories replayed, 57600 garden actions')
} else console.log(JSON.stringify(data))
