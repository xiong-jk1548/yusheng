import test from 'node:test'
import assert from 'node:assert/strict'
import { createGarden, takeGardenTurn, gardenCell, gardenPolicy } from '../src/garden.mjs'
import { newWorld, projection, maintenance, pulse, due } from '../src/shared-home.mjs'
import { householdEvents } from '../src/nursery.mjs'

const layout = {
  initial: (ids) => Object.fromEntries(ids.map((id) => [id, { room: 'lounge', x: 0, y: 0 }])),
  plan: () => null,
}
function world(options = {}) {
  const w = newWorld(['a', 'b', 'c'], layout, 0)
  w.garden = createGarden(options)
  return w
}
const step = (w) => {
  w.garden.slot = true
  return takeGardenTurn(w, w.brain.time, householdEvents, () => {})
}
const clone = (w) => JSON.parse(JSON.stringify(w))
test('same observations and draws produce the same choice before an unseen weather impulse', () => {
  const w = world(),
    other = clone(w)
  w.garden.delta = -1
  other.garden.delta = 1
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(projection(w).garden, projection(other).garden)
    step(w)
    step(other)
    assert.deepEqual(w.garden.steps, other.garden.steps)
  }
  assert.notEqual(w.garden.moisture, other.garden.moisture)
  assert(!('delta' in projection(w).garden))
})
test('server scheduler shares budget, pause and JSON restart preserve requests, and gaps do not catch up', () => {
  const w = world()
  pulse(w, w.next, layout)
  assert(w.garden.request)
  assert.equal(w.brain.mail.length, 1)
  maintenance(w, { op: 'pause' }, w.next)
  const left = clone(w.garden)
  pulse(w, w.next + 100 * w.period, layout)
  assert.deepEqual(clone(w.garden), left)
  assert.equal(w.brain.usage.turns, 1)
  maintenance(w, { op: 'resume' }, w.next)
  const restarted = clone(w)
  for (let i = 0; i < 41; i++) {
    for (const state of [w, restarted]) {
      const now = due(state)
      assert(pulse(state, now, layout))
      assert.equal(pulse(state, now, layout), false)
    }
  }
  assert.deepEqual(clone(w), clone(restarted))
  assert.equal(w.brain.usage.turns, 42)
  assert.equal(w.brain.usage.calls, 0)
  assert.equal(w.garden.steps.length, 3)
  assert.equal(w.garden.cycle, 4)
})
test('only paired work is shared, terminal receipts are one per action, learning and history remain bounded', () => {
  const w = world()
  let pairs = 0,
    nonzero = 0
  for (let i = 0; i < 1000; i++) pulse(w, due(w), layout)
  const g = w.garden
  assert(g.totals.helped && g.totals.declined && g.totals.expired)
  assert(g.totals.blooms > 0 && g.totals.blooms < g.cycle)
  assert.equal(
    g.totals.asked,
    g.totals.helped + g.totals.declined + g.totals.expired + Number(!!g.request),
  )
  assert(w.history.length <= 128 && g.feed.length <= 10)
  const receipts = Object.values(w.brain.agents).flatMap((a) =>
    a.events.filter((e) => e.source === 'garden' && e.kind === 'feedback'),
  )
  assert.equal(new Set(receipts.map((r) => r.intent)).size, receipts.length)
  for (const a of Object.values(w.brain.agents)) {
    assert(a.events.length <= 96 && a.messages.length <= 48)
    for (const p of gardenPolicy(a)) {
      assert(gardenCell(p.context, p.action))
      if (p.value !== 0) nonzero++
    }
  }
  for (const r of receipts.filter((r) => r.action === 'help')) {
    const request = receipts.find((e) => e.intent === r.reply)
    if (!request) continue
    assert.equal(request.action, 'ask-' + r.job)
    assert.equal(request.impact, r.impact)
    assert(Math.abs(r.impact) <= 0.5)
    pairs++
  }
  assert(nonzero && pairs)
})
test('a held recipient cannot execute or forge a job and an expired offer cannot be revived', () => {
  const w = world()
  step(w)
  const q = w.garden.request
  w.brain.agents[q.to].held = true
  step(w)
  step(w)
  assert.equal(w.garden.request, null)
  assert.equal(w.garden.totals.expired, 1)
  w.brain.agents[q.to].held = false
  maintenance(w, { op: 'send', id: q.from, to: q.to, text: 'garden help water' }, 0)
  for (let i = 0; i < 3; i++) step(w)
  assert(!w.garden.steps.some((r) => r.reply === q.root))
  assert.equal(w.garden.last.cycle, 1)
})
test('no social or frozen mode, communication budget and paused world gate', () => {
  for (const social of [false, true]) {
    const w = world({ social, learn: false })
    w.brain.limits.messages = 0
    for (let i = 0; i < 120; i++) step(w)
    assert.equal(w.garden.totals.asked, 0)
    for (const a of Object.values(w.brain.agents)) assert(gardenPolicy(a).every((r) => r.value === 0))
    w.brain.paused = true
    assert(!step(w))
    w.brain.paused = false
    w.brain.limits.turns = w.brain.usage.turns
    assert(!step(w))
  }
})

test('public diary uses an allowlist and same sensor state can end differently after different actions', () => {
  const w = world({ social: false, single: true })
  for (let i = 0; i < 5; i++) step(w)
  // Last available opportunity. Force different *learned values* in two copies,
  // with no change to environment, exploration draws or hidden scoring.
  w.garden.moisture = 1
  w.garden.tended = true
  const other = clone(w)
  for (const [state, action] of [
    [w, 'water'],
    [other, 'wait'],
  ]) {
    const a = state.brain.agents.a
    a.garden.cells['pot-1-1-late-free.' + action] = { n: 3, value: 1 }
    step(state)
  }
  assert.equal(w.garden.last.bloom, true)
  assert.equal(other.garden.last.bloom, false)
  w.garden.last.note = 'private-fixture'
  w.garden.last.impacts[0].identity = 'private-fixture'
  w.garden.feed[0].raw = 'private-fixture'
  assert(!JSON.stringify(projection(w)).includes('private-fixture'))
})
