import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { newWorld, projection, pulse, interact, maintenance, due, report } from '../src/shared-home.mjs'
const ids = ['one', 'two', 'three']
const layout = {
  initial: () => Object.fromEntries(ids.map((k, i) => [k, { room: 'lounge', x: i * 200, y: 600 }])),
  plan: (members, { agent, room }) => {
    const { x, y } = members[agent]
    return {
      changes: { [agent]: { x, y, room } },
      path: [
        { x, y },
        { x: x + 50, y },
      ],
    }
  },
  land: () => ({ x: 200, y: 640 }),
}
const create = () => newWorld(ids, layout, 0, 30000)
const cmd = (w, id, action, extra = {}) => ({
  id,
  action,
  revision: w.members[id].revision,
  requestId: randomUUID(),
  ...extra,
})
test('a clock gap closes stale movement without guessing an outcome or running missed turns', () => {
  const w = create()
  pulse(w, 30000, layout)
  assert(w.motion)
  const t = 30000 * 120
  pulse(w, t, layout)
  assert.equal(w.counts.missed, 118)
  assert.equal(w.counts.interruptions, 1)
  assert.equal(w.brain.round, 2)
  assert.equal(w.counts.arrivals, 0)
  assert.equal(pulse(w, t, layout), false)
  assert.equal(report(w).usage.calls, 0)
})
test('bounded history, no offline rewards, one subsequent touch supplies at most one sample', () => {
  const w = create()
  for (let i = 0; i < 350; i++) {
    pulse(w, due(w), layout)
    pulse(w, due(w), layout)
  }
  assert.equal(w.counts.arrivals, 350)
  assert.equal(w.counts.attention, 0)
  assert.equal(w.history.length, 128)
  assert.equal(w.brain.journal.length, 0)
  for (const a of Object.values(w.brain.agents)) {
    assert.equal(a.score, 0)
    assert(a.events.length <= 96 && a.messages.length <= 48)
  }
  const id = ids.find((k) => w.members[k].candidate && w.members[k].candidate.expires > w.next - 1000)
  assert(id)
  const now = w.members[id].candidate.expires - 29999
  const c = cmd(w, id, 'pet')
  interact(w, c, now, layout)
  assert.throws(() => interact(w, c, now, layout))
  interact(w, cmd(w, id, 'pet'), now + 3000, layout)
  assert.equal(w.counts.attention, 1)
  assert.equal(w.brain.agents[id].score, 1)
  assert.equal(report(w, id, null).receipts.at(-1).source, 'attention')
})
test('holds interrupt, reject invalid release, expire once, and do not expose the lease', () => {
  const w = create()
  pulse(w, 30000, layout)
  const id = w.motion.action === 'rest' ? 'two' : w.motion.agent
  const before = w.counts.interruptions
  interact(w, cmd(w, id, 'carry'), 30100, layout, 'stored-secret')
  const view = JSON.stringify(projection(w))
  assert(!view.includes('stored-secret') && !view.includes('brain'))
  assert.throws(() => interact(w, cmd(w, id, 'land', { lease: 'a'.repeat(48) }), 30101, layout, 'wrong'))
  assert.throws(() => interact(w, cmd(w, id, 'pet', { x: 0 }), 30101, layout))
  pulse(w, 45100, layout)
  pulse(w, 45100, layout)
  assert.equal(w.counts.expired, 1)
  assert.equal(w.brain.agents[id].held, false)
  assert(w.counts.interruptions >= before)
})
test('paused mailbox survives a checkpoint, delivery is private and privileged commands stay bounded', () => {
  const w = create()
  maintenance(w, { op: 'send', id: 'one', to: 'two', text: 'private test' }, 0)
  maintenance(w, { op: 'pause' }, 0)
  const copy = JSON.parse(JSON.stringify(w))
  pulse(copy, 30000, layout)
  assert.equal(copy.brain.mail.length, 1)
  maintenance(copy, { op: 'resume' }, 31000)
  pulse(copy, 60000, layout)
  const m = copy.brain.agents.two.messages[0]
  assert.equal(report(copy, 'two', m.id).text, 'private test')
  assert.throws(() => report(copy, 'three', m.id))
  assert.throws(() => maintenance(copy, { op: 'cast' }, 60000))
  assert(!JSON.stringify(projection(copy)).includes('private test'))
})
