import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { world, cycle } from '../credit/common.mjs'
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
function update(bank, m, c, y, rate) {
  const d = rate * (y - read(bank, m, c)),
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
const heads = ['private', 'public', 'privateN', 'publicN', 'privateS', 'publicS', 'halfN']
const forks = []
function fork(w, seed, i) {
  function doOne(action) {
    const v = structuredClone(w)
    cycle(v, take, { forced: [action] })
    return v.garden.steps
      .map((a) => [a.id, a.action, a.cost, a.job])
      .concat([[+v.garden.last.bloom, v.garden.last.net]])
  }
  const wait = doOne('wait'),
    tend = doOne('tend')
  assert.equal(wait[0][0], tend[0][0])
  forks.push({ seed, i, wait, tend })
}
function run(seed, mode, who) {
  const w = world(seed, 'table'),
    g = w.garden,
    s = w.brain
  const bank = byId(() => Object.fromEntries(heads.map((h) => [h, {}])))
  const tie = random(seed * 30011),
    rows = []
  for (let i = 1; i <= 200; i++) {
    if (mode === 'old' && i >= 55 && i % 10 === 5) fork(w, seed, i)
    const probes = []
    for (let j = 0; j < 6; j++) {
      g.slot = true
      const { id, context, choices, explore } = preview(w)
      const u = tie()
      function pick(head) {
        const scores = choices.map((m) => read(bank[id][head], m, context))
        const pool = choices.filter((_, k) => scores[k] === Math.max(...scores))
        return pool[Math.floor(u * pool.length)]
      }
      const greedy = heads.map(pick)
      if (mode === 'old') probes.push(greedy.map((m) => +(m === 'wait')).join(''))
      const forced = []
      if (i > 50 && !explore && mode !== 'old' && (!who || id === who))
        forced[j] = greedy[heads.indexOf(mode)]
      assert(take(w, s.time, householdEvents, () => {}, { forced }))
      const a = g.steps[j],
        e = s.agents[id].events.find((e) => e.id === a.root)
      assert.equal(a.context, context)
      assert.equal(a.id, id)
      assert.deepEqual(e.choices, choices)
      assert.equal(e.explore, explore)
    }
    const cost = byId(() => 0),
      count = byId(() => 0)
    for (const a of g.steps) {
      cost[a.id] += a.cost
      count[a.id]++
    }
    const income = byId((id) => 4 * Number(g.last.bloom) - cost[id])
    assert.equal(
      Object.values(income).reduce((s, v) => s + v, 0),
      g.last.net,
    )
    for (const a of g.steps)
      for (const head of heads) {
        const own = income[a.id] / 4,
          shared = g.last.net / 16
        const y = head.startsWith('private') ? own : head === 'halfN' ? (own + shared) / 2 : shared
        const rate = head.endsWith('S') ? 0.04 : head.endsWith('N') ? 0.06 / count[a.id] : 0.06
        update(bank[a.id][head], a.action, a.context, y, rate)
      }
    assert.equal(g.request, null)
    const row = [
      g.weather,
      g.initial,
      g.delta,
      +g.last.bloom,
      g.last.net,
      g.steps.map((a) => [a.id, a.action, a.cost, a.job]),
    ]
    if (mode === 'old') row.push(probes)
    rows.push(row)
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
for (let seed = 9401; seed <= 9420; seed++) {
  let base
  for (const mode of ['old', ...heads])
    for (const who of [null, ...(heads.slice(0, 4).includes(mode) ? ids : [])]) {
      const rows = run(seed, mode, who)
      base ??= rows
      rows.forEach((r, i) =>
        assert.deepEqual(r.slice(0, i < 50 ? 6 : 3), base[i].slice(0, i < 50 ? 6 : 3)),
      )
      records.push({ seed, mode, who, rows })
    }
}
for (const [name, a] of Object.entries({ forks, records })) {
  const path = new URL('../../results/allocation/' + name + '.json', import.meta.url)
  const text = '[\n' + a.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n'
  if (process.argv[2] === 'study') writeFileSync(path, text, { flag: 'wx' })
  else assert.ok(readFileSync(path, 'utf8') === text)
  console.log(name, a.length)
}
