import test from 'node:test'
import assert from 'node:assert/strict'
import { createCreek, creekTurn, visible, decide, consume, creekScene } from '../src/creek.mjs'
import { createGarden } from '../src/garden.mjs'
import { newWorld, pulse, projection } from '../src/shared-home.mjs'
import { createEco, person, labor } from '../src/ecology.mjs'
import { householdEvents } from '../src/nursery.mjs'
const layout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { x: 0, y: 0, room: 'lounge' }])),
  plan: () => null,
}
function setup() {
  const w = newWorld(['a', 'b', 'c'], layout, 0)
  const g = (w.garden = createGarden()),
    e = (g.eco = createEco()),
    c = (e.creek = createCreek())
  const step = (id, act = 'rest', z, who, ids = w.brain.ids) => {
    c.cursor = ids.indexOf(id)
    creekTurn(
      w,
      0,
      householdEvents,
      () => {},
      ids,
      () => 0.99,
      () => ({ act, z, who, key: act }),
    )
  }
  return { w, c, e, step }
}
test('private evidence, directed sharing, contested last stone and fresh verification', () => {
  const { c, w, e, step } = setup()
  c.stock[0] = 1
  step('a', 'explore', 'bank')
  const view = () => visible(e, 'c', w.brain.ids, 'rain', true)
  const before = view()
  c.stock[1] = 0
  assert.deepEqual(view(), before)
  assert.deepEqual(before.notes, {})
  step('a', 'tell', 'bank', 'b')
  step('b', 'gather', 'bank')
  assert.equal(c.people.b.stone, 1)
  assert.equal(c.people.a.notes.bank.rich, true)
  step('a', 'gather', 'bank')
  assert.equal(c.people.a.stone, 0)
  assert.equal(c.people.a.notes.bank.rich, false)
  assert.equal(c.stats.checked, 1)
  assert.equal(c.people.b.relations.a, 0.3)
  assert.deepEqual(view().notes, {})
  assert.doesNotMatch(
    JSON.stringify(projection(w)),
    /bank|ridge|stock|notes|relations|values|origin|untilSecret/,
  )
})
test('expired maps and unanswered invitations cannot revive stale knowledge', () => {
  const { c, e, w, step } = setup()
  step('a', 'explore', 'bank')
  step('a', 'tell', 'bank', 'b')
  step('a', 'invite', 'ridge', 'b')
  for (let i = 0; i < 14; i++) step('c')
  step('b')
  assert.equal(c.stats.expired, 1)
  assert.equal(c.stats.received, 0)
  assert.deepEqual(c.pending, {})
  assert.deepEqual(c.people.a.notes, {})
  assert.deepEqual(visible(e, 'b', w.brain.ids, 'heat', true).notes, {})
})
test('refusal changes partner choice, joint survey and trade require consent', () => {
  const { c, e, w, step } = setup()
  const ask = () => decide(visible(e, 'a', w.brain.ids, 'rain', true), [0.9, 0.23, 0])
  assert.equal(ask().who, 'b')
  step('a', 'invite', 'ridge', 'b')
  step('b', 'decline', undefined, 'a')
  assert.equal(c.stats.refused, 1)
  assert.equal(ask().who, 'c')
  step('a', 'invite', 'ridge', 'c')
  step('c', 'join', undefined, 'a')
  assert.deepEqual(c.people.a.notes.ridge, c.people.c.notes.ridge)
  step('c', 'gather', 'ridge')
  person(e, 'a').berries = 1
  step('a', 'trade', undefined, 'c')
  step('c', 'swap', undefined, 'a')
  assert.equal(c.stats.traded, 1)
  assert.equal(person(e, 'c').berries, 1)
  assert.equal(person(e, 'a').berries, 0)
  assert.equal(c.people.a.stone, 1)
  assert.equal(c.people.c.stone, 0)
})
test('three-turn delay, real non-builder consumption, one settlement per part, renewal', () => {
  const { c, e, w, step } = setup()
  e.water = 0
  for (const id of ['a', 'b']) {
    step(id, 'explore', 'bank')
    step(id, 'gather', 'bank')
    step(id, 'build')
  }
  step('c')
  step('c')
  assert.equal(e.water, 0)
  assert.throws(() => labor(e, 'c', 'water', 3, false))
  step('c')
  assert.equal(e.water, 1)
  labor(e, 'c', 'water', 3, false)
  consume(c, 'c')
  assert.equal(c.stats.other, 1)
  for (let i = 0; i < 10; i++) step('c')
  assert.equal(c.pieces.length, 0)
  assert.equal(e.water, 6)
  for (const id of ['a', 'b']) {
    const events = w.brain.agents[id].events.filter((r) => r.kind === 'creek-return')
    assert.equal(events.length, 1)
    assert.equal(events[0].reward, 0.125)
  }
})
test('paused and resumed runs preserve delayed events and trajectory', () => {
  const { w } = setup()
  const run = (x) => {
    for (let i = 0; i < 2400; i++) pulse(x, x.next, layout)
  }
  run(w)
  w.brain.paused = true
  const prior = JSON.stringify(w.garden.eco.creek)
  pulse(w, w.next, layout)
  assert.equal(JSON.stringify(w.garden.eco.creek), prior)
  w.brain.paused = false
  const copy = JSON.parse(JSON.stringify(w))
  run(copy)
  run(w)
  assert.deepEqual(JSON.parse(JSON.stringify(w)), JSON.parse(JSON.stringify(copy)))
  assert(w.garden.eco.creek.stats.opened > 0)
  assert.equal(w.brain.usage.calls, 0)
})
test('a queued trade cannot spend a berry twice or overwrite another offer', () => {
  const { c, e, step } = setup()
  step('c', 'explore', 'bank')
  step('c', 'gather', 'bank')
  person(e, 'a').berries = 1
  step('a', 'trade', undefined, 'c')
  step('b', 'ask', undefined, 'c')
  assert.equal(c.pending.c.from, 'a')
  assert.equal(c.feed.at(-1).action, 'busy')
  person(e, 'a').berries = 0
  step('c', 'swap', undefined, 'a')
  assert.equal(c.feed.at(-1).action, 'lapsed')
  assert.equal(c.stats.traded, 0)
  assert.equal(c.people.c.stone, 1)
  assert.equal(person(e, 'c').berries, 0)
  assert.deepEqual(c.pending, {})
})
test('full tank earns no return, disabled creek cannot credit old water', () => {
  const { c, w, e, step } = setup()
  for (const id of ['a', 'b']) {
    step(id, 'explore', 'bank')
    step(id, 'gather', 'bank')
    step(id, 'build')
  }
  for (let i = 0; i < 12; i++) step('c')
  assert.equal(c.stats.opened, 1)
  assert.equal(c.stats.added, 0)
  assert.equal(w.brain.agents.a.events.find((r) => r.kind === 'creek-return').reward, 0)
  c.enabled = false
  c.tagged = c.remaining = 1
  labor(e, 'c', 'water', 3, false)
  consume(c, 'c')
  assert.equal(c.stats.used, 0)
  assert.equal(c.tagged, 0)
  assert.deepEqual(creekScene(c), {})
})
