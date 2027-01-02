import { newWorld } from '../../src/shared-home.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { createGarden, takeGardenTurn } from '../mapping/garden-fixture.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
export function world(seed, predictor) {
  const w = newWorld(
    ['a', 'b', 'c', 'd'],
    { initial: (ids) => Object.fromEntries(ids.map((id) => [id, { room: 'lounge', x: 0, y: 0 }])) },
    0,
  )
  w.garden = createGarden({ seed, predictor })
  return w
}
export function cycle(w, take = takeGardenTurn, config) {
  const g = w.garden
  for (let i = 0; i < 6; i++) {
    g.slot = true
    assert(take(w, w.brain.time, householdEvents, () => {}, config))
  }
  return [
    g.weather,
    g.initial,
    g.delta,
    g.steps.map((s) => s.id + ':' + s.action),
    g.last.spent,
    +g.last.bloom,
    g.last.net,
  ]
}
export function seal(name, rows) {
  const path = new URL('../../results/credit/' + name + '.json', import.meta.url)
  const data = '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (process.argv[2] === 'study') writeFileSync(path, data, { flag: 'wx' })
  else assert.ok(readFileSync(path, 'utf8') === data, name)
}
