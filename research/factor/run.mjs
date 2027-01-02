import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { world } from '../credit/common.mjs'
import { takeGardenTurn as take } from '../credit/fixture.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { main, modes, target, learner, pick } from './model.mjs'
const ids = ['a', 'b', 'c', 'd']
const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
function preview(w) {
  // Only copy fields mutable before the decision event. Stop before committing any action.
  const s = w.brain
  const agents = byId((id) => {
    const a = s.agents[id]
    assert.equal(a.versions.length, 0)
    return { ...a, events: [], messages: a.messages.slice(), relations: structuredClone(a.relations) }
  })
  const p = { ...w, garden: { ...w.garden }, brain: { ...s, agents, mail: s.mail.slice() } }
  const done = Symbol()
  let obs
  try {
    take(
      p,
      p.brain.time,
      {
        ...householdEvents,
        event: (s, id, kind, text, row) => {
          assert.equal(kind, 'decision')
          obs = { id, context: row.context, choices: row.choices, explore: row.explore }
          throw done
        },
      },
      () => {},
    )
  } catch (e) {
    if (e !== done) throw e
  }
  assert(obs)
  return obs
}
function draw(g, stream) {
  let x = g.seed ^ Math.imul(g.cycle, 0x9e3779b9) ^ Math.imul(stream, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
function run(seed, mode) {
  const w = world(seed, 'table'),
    s = w.brain,
    g = w.garden,
    rows = []
  const heads = mode === 'TO' ? [...main, 'TOhalf', 'LOhalf'] : [mode]
  const banks = Object.fromEntries(heads.map((h) => [h, byId(() => learner(h))]))
  const audit = Object.fromEntries(
    heads.map((h) => [h, { loss: 0, wait: 0, change: 0, vsFull: 0, n: 0 }]),
  )
  for (let i = 1; i <= 200; i++) {
    for (let j = 0; j < 6; j++) {
      g.slot = true
      const obs = preview(w)
      const { id, context, choices, explore } = obs
      const peer = s.agents[id].garden?.partners[g.request?.from]
      const bonus = peer?.helped !== undefined ? (0.12 * peer.useful) / (2 + peer.helped) : 0
      const u = draw({ seed, cycle: i }, 11 + 10 * j)
      const greedy = Object.fromEntries(heads.map((h) => [h, pick(banks[h][id], obs, bonus, u)]))
      const forced = []
      if (i > 50 && !explore && mode !== 'TO') forced[j] = greedy[mode].action
      assert(take(w, s.time, householdEvents, () => {}, { forced }))
      const a = g.steps[j],
        e = s.agents[id].events.find((e) => e.id === a.root)
      assert.equal(a.context, context)
      assert.equal(a.id, id)
      assert.deepEqual(e.choices, choices)
      assert.equal(e.explore, explore)
      if (mode === 'TO') {
        assert.deepEqual(greedy.TO.scores, e.scores)
        if (!explore) assert.equal(greedy.TO.action, a.action)
        if (i > 50)
          for (const h of heads) {
            const r = audit[h]
            r.n++
            r.wait += +(greedy[h].action === 'wait')
            r.change += +(greedy[h].action !== greedy.TO.action)
            r.vsFull += +(greedy[h].action !== greedy[h.slice(0, 2)].action)
          }
      }
    }
    const cost = byId(() => 0),
      count = byId(() => 0)
    for (const a of g.steps) {
      cost[a.id] += a.cost
      count[a.id]++
    }
    const y = +g.last.bloom,
      total = g.last.spent
    assert.equal(
      Object.values(cost).reduce((a, b) => a + b),
      total,
    )
    assert(total <= 18)
    for (const h of heads) {
      const data = g.steps.map((a) => ({
        a,
        value: target(h[1], y, a.cost, cost[a.id], total) / (h.endsWith('half') ? 2 : 1),
      }))
      if (i > 50 && mode === 'TO')
        for (const { a, value } of data)
          audit[h].loss += (banks[h][a.id].predict(a.context, a.action) - value) ** 2
      for (const { a, value } of data) banks[h][a.id].update(a.context, a.action, value, count[a.id])
    }
    rows.push([
      g.weather,
      g.initial,
      g.delta,
      y,
      g.last.net,
      g.steps.map((a) => [a.id, a.action, a.cost, a.job]),
    ])
    for (const a of Object.values(s.agents)) {
      a.events = []
      a.messages = []
    }
    assert.equal(g.request, null)
  }
  assert.equal(s.usage.turns, 1200)
  assert.equal(s.usage.calls, 0)
  return { seed, mode, rows, ...(mode === 'TO' ? { audit } : {}) }
}
const records = []
for (let seed = 9501; seed <= 9520; seed++) {
  let base
  for (const mode of modes) {
    const r = run(seed, mode)
    base ??= r.rows
    r.rows.forEach((row, i) =>
      assert.deepEqual(row.slice(0, i < 50 ? 6 : 3), base[i].slice(0, i < 50 ? 6 : 3)),
    )
    records.push(r)
  }
}
const path = new URL('../../results/factor/records.json', import.meta.url)
const text = '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === text)
console.log('factor', records.length)
