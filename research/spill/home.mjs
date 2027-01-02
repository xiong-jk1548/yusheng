import assert from 'node:assert/strict'
import { seal } from './world.mjs'
import diagnostic from '../../results/spill/summary.json' with { type: 'json' }
import { world } from '../credit/common.mjs'
import { takeGardenTurn as take } from '../credit/fixture.mjs'
import { householdEvents } from '../../src/nursery.mjs'
import { target, pick } from '../factor/model.mjs'
import { make } from './model.mjs'
assert(Object.values(diagnostic[0].gate).some((v) => v.pass))
const modes = ['T', 'L', 'R', 'P']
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
  const bank = byId(() => make(mode))
  for (let i = 1; i <= 200; i++) {
    for (let j = 0; j < 6; j++) {
      g.slot = true
      const obs = preview(w)
      const { id, context, choices, explore } = obs
      const peer = s.agents[id].garden?.partners[g.request?.from]
      const bonus = peer?.helped !== undefined ? (0.12 * peer.useful) / (2 + peer.helped) : 0
      const u = draw({ seed, cycle: i }, 11 + 10 * j)
      const greedy = pick(bank[id], obs, bonus, u)
      const forced = []
      if (i > 50 && !explore && mode !== 'T') forced[j] = greedy.action
      assert(take(w, s.time, householdEvents, () => {}, { forced }))
      const a = g.steps[j],
        e = s.agents[id].events.find((e) => e.id === a.root)
      assert.equal(a.context, context)
      assert.equal(a.id, id)
      assert.deepEqual(e.choices, choices)
      assert.equal(e.explore, explore)
      if (mode === 'T') {
        assert.deepEqual(greedy.scores, e.scores)
        if (!explore) assert.equal(greedy.action, a.action)
      }
    }
    const y = +g.last.bloom
    assert(g.last.spent <= 18)
    for (const a of g.steps) bank[a.id].update(a.context, a.action, target('O', y, a.cost), 1)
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
  return { seed, mode, rows }
}
const records = []
for (let seed = 9701; seed <= 9720; seed++) {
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
seal('home', records)
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
function stats(rows) {
  const hist = byId(() => ({})),
    pay = byId(() => 0),
    op = byId(() => 0)
  let wait = 0
  for (const [, , , y, g, steps] of rows) {
    for (const id of ids) {
      pay[id] += 4 * y
      op[id] += +steps.some((s) => s[0] === id)
    }
    for (const [id, m, c] of steps) {
      hist[id][m] = (hist[id][m] ?? 0) + 1
      pay[id] -= c
      wait += +(m === 'wait')
    }
  }
  const tv = []
  for (const [i, a] of ids.entries())
    for (const b of ids.slice(i + 1)) {
      const freq = (id, m) => (hist[id][m] ?? 0) / Object.values(hist[id]).reduce((x, y) => x + y, 0)
      const acts = new Set([...Object.keys(hist[a]), ...Object.keys(hist[b])])
      tv.push([...acts].reduce((s, m) => s + Math.abs(freq(a, m) - freq(b, m)), 0) / 2)
    }
  return {
    net: avg(rows.map((r) => r[4])),
    bloom: avg(rows.map((r) => r[3])),
    spent: avg(rows.map((r) => 16 * r[3] - r[4])),
    wait: wait / rows.length,
    tv: avg(tv),
    opp: avg(Object.values(op)) / rows.length,
    min: Math.min(...Object.values(pay)) / rows.length,
  }
}
const result = {}
for (const [label, start, end] of [
  ['all', 50, 200],
  ['first', 50, 100],
  ['second', 100, 200],
]) {
  const block = (result[label] = {})
  for (const mode of modes) {
    const samples = records.filter((r) => r.mode === mode).map((r) => stats(r.rows.slice(start, end)))
    block[mode] = {
      ...Object.fromEntries(Object.keys(samples[0]).map((k) => [k, avg(samples.map((x) => x[k]))])),
      samples,
    }
    console.log(
      label,
      mode,
      ...Object.values(block[mode])
        .slice(0, -1)
        .map((x) => +x.toFixed(4)),
    )
  }
  for (const k of ['T', 'L', 'P'])
    block['over' + k] = {
      delta: block.R.net - block[k].net,
      wins: block.R.samples.filter((v, i) => v.net > block[k].samples[i].net).length,
    }
}
result.adopt =
  ['T', 'L'].every((k) => result.all['over' + k].delta >= 0.5 && result.all['over' + k].wins >= 14) &&
  [result.first, result.second].every((b) => b.R.net > b.T.net && b.R.bloom >= b.T.bloom - 0.02)
seal('home-score', [result])
console.log(result.all.overT, result.all.overL, result.all.overP, result.adopt)
