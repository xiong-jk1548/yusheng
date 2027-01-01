import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { newWorld } from './src/shared-home.mjs'
import { householdEvents } from './src/nursery.mjs'
import { createGarden, takeGardenTurn } from './research/mapping/garden-fixture.mjs'
const layout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { room: 'lounge', x: 0, y: 0 }])),
}
const rows = []
for (let seed = 9001; seed <= 9020; seed++) {
  let weather
  for (const predictor of ['table', 'linear', 'pairs']) {
    const w = newWorld(['a', 'b', 'c', 'd'], layout, 0)
    const g = (w.garden = createGarden({ seed, predictor }))
    const rounds = []
    for (let i = 0; i < 200; i++) {
      for (let j = 0; j < 6; j++) {
        g.slot = true
        assert(takeGardenTurn(w, w.brain.time, householdEvents, () => {}))
      }
      assert.equal(g.last.cycle, i + 1)
      assert(g.last.spent <= 18)
      rounds.push([
        g.weather,
        g.initial,
        g.delta,
        g.steps.map((s) => s.id + ':' + s.action),
        g.last.spent,
        +g.last.bloom,
        g.last.net,
      ])
    }
    const tape = rounds.map((r) => r.slice(0, 3))
    weather ??= tape
    assert.deepEqual(tape, weather)
    assert.equal(w.brain.usage.turns, 1200)
    assert.equal(w.brain.usage.calls, 0)
    const banks = Object.values(w.brain.agents).map((a) => a.garden.predictors?.[predictor])
    if (predictor !== 'table')
      assert.equal(
        banks.flatMap((b) => b.rows).reduce((s, r) => s + r.n, 0),
        1200,
      )
    rows.push({
      seed,
      predictor,
      totals: g.totals,
      bytes: banks.map((b) => (b ? Buffer.byteLength(JSON.stringify(b)) : 0)),
      rounds,
    })
  }
}
const path = new URL('./results/mapping/garden.json', import.meta.url)
const data = '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
if (process.argv[2] === 'study') writeFileSync(path, data, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === data)
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const net = (r) => mean(r.rounds.map((a) => a[6]))
const blocks = {}
for (const name of ['table', 'linear', 'pairs']) {
  const rs = (blocks[name] = rows.filter((r) => r.predictor === name))
  console.log(
    name,
    mean(rs.map(net)),
    mean(rs.map((r) => r.totals.asked)),
    Math.max(...rs.flatMap((r) => r.bytes)),
  )
  for (const offset of [0, 100]) {
    const half = rs.flatMap((r) => r.rounds.slice(offset, offset + 100))
    console.log(
      offset,
      [4, 5, 6].map((j) => mean(half.map((a) => a[j]))),
    )
  }
}
for (const base of ['table', 'linear'])
  console.log('pairs over', base, blocks.pairs.filter((r, i) => net(r) > net(blocks[base][i])).length)
