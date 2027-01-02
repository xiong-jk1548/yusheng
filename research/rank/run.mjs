import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { world, cycle } from '../credit/common.mjs'
import { takeGardenTurn as take, createGarden } from '../credit/fixture.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { random } from '../../src/scenario.mjs'
import { fresh, update, scores, fee } from './model.mjs'
import { summarize } from './score.mjs'
function seal(name, data) {
  const path = new URL('../../results/rank/' + name + '.json', import.meta.url)
  const text = '[\n' + data.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n'
  if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
  else assert.ok(readFileSync(path, 'utf8') === text, name)
}
function preview(w) {
  const p = structuredClone(w)
  p.garden.slot = true
  let menu
  assert(take(p, p.brain.time, householdEvents, () => {}, { capture: (c) => (menu = c.choices) }))
  return { soil: p.garden.initial, weather: p.garden.weather, menu }
}
function train(seed) {
  const w = world(seed, 'table'),
    b = fresh(),
    select = random(seed * 10007),
    noise = random(seed * 20011)
  const log = [],
    snapshots = []
  for (let i = 1; i <= 200; i++) {
    w.garden.cursor = 0
    const x = preview(w),
      m = x.menu[Math.floor(select() * x.menu.length)]
    const row = cycle(w, take, { forced: [m], capture: (c) => assert.deepEqual(c.choices, x.menu) })
    assert.equal(row[3][0], 'a:' + m)
    assert.equal(w.garden.steps[0].cost, fee(m))
    assert(row[4] <= 18)
    const z = noise() < 0.5 ? -0.5 : 0.5
    update(b, x, m, row[5], row[4], z)
    log.push([x, row, z])
    // Completed rounds have no outstanding requests. The fixture never reads historic events.
    for (const a of Object.values(w.brain.agents)) {
      a.events = []
      a.messages = []
    }
    assert.equal(w.garden.request, null)
    if (i % 100 === 0) snapshots.push(structuredClone({ w, b }))
  }
  assert.equal(w.brain.usage.turns, 1200)
  assert.equal(w.brain.usage.calls, 0)
  return { seed, log, snapshots }
}
function grid(seed) {
  const cells = []
  let next = 10000000 + 100000 * (seed - 9201)
  for (let soil = 0; soil < 5; soil++)
    for (const weather of ['heat', 'rain', 'mild']) {
      const tapes = []
      while (tapes.length < 8) {
        const g = createGarden({ seed: next++ })
        if (g.initial === soil && g.weather === weather) tapes.push(g)
      }
      cells.push(tapes)
    }
  assert(next < 10000000 + 100000 * (seed - 9200))
  return cells
}
function probe({ w, b }, tapes, flip) {
  const base = structuredClone(w)
  base.garden = tapes[0]
  const x = preview(base),
    pred = scores(b, x)
  const bands = tapes.map((g) => {
    const runs = x.menu.map((m) => {
      const branch = structuredClone(w)
      branch.garden = structuredClone(g)
      if (flip) branch.garden.delta *= -1
      const row = cycle(branch, take, {
        forced: [m],
        capture: (c) => {
          assert.deepEqual(c.choices, x.menu)
          pred.host ??= c.scores
          assert.deepEqual(c.scores, pred.host)
        },
      })
      assert.equal(row[3][0], 'a:' + m)
      assert.equal(row[0], x.weather)
      assert.equal(row[1], x.soil)
      assert(row[4] <= 18)
      return [row[5], row[4], row[3], branch.garden.steps.map((s) => s.job)]
    })
    return { seed: g.seed, delta: flip ? -g.delta : g.delta, runs }
  })
  return { x, pred, bands }
}
const history = [],
  probes = []
for (let seed = 9201; seed <= 9220; seed++) {
  const { log, snapshots } = train(seed)
  history.push({ seed, log })
  const cells = grid(seed)
  for (const phase of ['stable', 'shock', 'later']) {
    const state = snapshots[+(phase === 'later')]
    probes.push({ seed, phase, cells: cells.map((t) => probe(state, t, phase !== 'stable')) })
  }
}
seal('history', history)
seal('probes', probes)
seal('summary', [summarize(probes)])
