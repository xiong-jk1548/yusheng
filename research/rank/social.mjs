import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { world } from '../credit/common.mjs'
import { takeGardenTurn as take } from '../credit/fixture.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { random } from '../../src/scenario.mjs'
const ids = ['a', 'b', 'c', 'd']
const byId = (f) => Object.fromEntries(ids.map((id) => [id, f(id)]))
function input(context) {
  const [, s, , p] = context.split('-')
  return [0, 1 + Number(s), 6 + ['heat', 'rain', 'mild', 'late'].indexOf(p)]
}
function read(bank, m, c) {
  return input(c).reduce((s, j) => s + (bank[m]?.[j] ?? 0), 0)
}
function update(bank, m, c, y) {
  const d = 0.06 * (y - read(bank, m, c)),
    w = (bank[m] ??= Array(10).fill(0))
  for (const j of input(c)) w[j] += d
}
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
function run(seed, mode) {
  const w = world(seed, 'table'),
    g = w.garden,
    s = w.brain,
    bank = byId(() => ({ private: {}, public: {} }))
  const tie = random(seed * 30011),
    rows = []
  for (let i = 0; i < 200; i++) {
    for (let j = 0; j < 6; j++) {
      g.slot = true
      const { id, context, choices, explore } = preview(w)
      const type = mode === 'solo' ? (id === 'a' ? 'private' : 'old') : mode
      const u = tie()
      const forced = []
      if (i >= 50 && !explore && type !== 'old') {
        const scores = choices.map((m) => read(bank[id][type], m, context))
        const pool = choices.filter((_, k) => scores[k] === Math.max(...scores))
        forced[j] = pool[Math.floor(u * pool.length)]
      }
      assert(take(w, s.time, householdEvents, () => {}, { forced }))
      const actual = g.steps[j]
      assert.equal(actual.context, context)
      assert.equal(actual.id, id)
      const event = s.agents[id].events.find((e) => e.id === actual.root)
      assert.deepEqual(event.choices, choices)
      assert.equal(event.explore, explore)
    }
    const paid = byId(() => 0)
    for (const a of g.steps) paid[a.id] += a.cost
    const account = byId((id) => 4 * Number(g.last.bloom) - paid[id])
    assert.equal(
      Object.values(account).reduce((a, b) => a + b),
      g.last.net,
    )
    for (const a of g.steps) {
      update(bank[a.id].private, a.action, a.context, account[a.id] / 4)
      update(bank[a.id].public, a.action, a.context, g.last.net / 16)
    }
    assert.equal(g.request, null)
    rows.push([
      g.weather,
      g.initial,
      g.delta,
      +g.last.bloom,
      g.last.net,
      g.steps.map((a) => [a.id, a.action, a.cost, a.job]),
    ])
    for (const a of Object.values(s.agents)) {
      a.events = []
      a.messages = []
    }
  }
  assert.equal(s.usage.turns, 1200)
  assert.equal(s.usage.calls, 0)
  return rows
}
const records = []
for (let seed = 9301; seed <= 9320; seed++) {
  let base
  for (const mode of ['old', 'solo', 'private', 'public']) {
    const rows = run(seed, mode)
    base ??= rows
    rows.forEach((r, i) =>
      assert.deepEqual(r.slice(0, i < 50 ? 6 : 3), base[i].slice(0, i < 50 ? 6 : 3)),
    )
    records.push({ seed, mode, rows })
  }
}
const path = new URL('../../results/rank/social.json', import.meta.url)
const text = '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
else assert.ok(readFileSync(path, 'utf8') === text)
console.log('social', records.length)
