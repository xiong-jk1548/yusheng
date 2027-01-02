import { world, cycle } from '../credit/common.mjs'
import { takeGardenTurn } from '../credit/fixture.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
export function seal(name, rows) {
  const p = new URL('../../results/spill/' + name + '.json', import.meta.url)
  const data = '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (process.argv[2] === 'study') writeFileSync(p, data, { flag: 'wx' })
  else assert.ok(readFileSync(p, 'utf8') === data, name)
}
export const id = (m, t, h) => ['pot', m, +t, h, 'free'].join('-')
export const contexts = Array.from({ length: 30 }, (_, i) =>
  id(i % 5, Math.floor(i / 5) % 2, ['heat', 'rain', 'mild'][Math.floor(i / 10)]),
)
export function trial(seed, c, m, flip, miss, suffix = []) {
  const [, soil, t, weather] = c.split('-')
  const w = world(seed, 'table')
  const g = w.garden
  Object.assign(g, {
    social: false,
    learn: false,
    moisture: +soil,
    initial: +soil,
    weather,
    delta: miss || weather === 'mild' ? 0 : (weather === 'heat' ? -1 : 1) * (flip ? -1 : 1),
  })
  const row = cycle(w, takeGardenTurn, { forced: [+t ? 'tend' : 'wait', 'wait', m, ...suffix] })
  assert.equal(g.steps[2].context, c)
  return {
    row,
    menus: g.steps.map((s) => w.brain.agents[s.id].events.find((e) => e.id === s.root).choices),
  }
}
