import test from 'node:test'
import assert from 'node:assert/strict'
import { start, view, step, propose, stats } from '../src/interest.mjs'
import { experience, intervene, pair, schedule } from '../src/interest-world.mjs'
import { analyse, count } from '../interest-study.mjs'
import { person } from '../src/ecology.mjs'

const high = [0.9, 0.9, 0.9, 0.9, 0.1, 0.9]
const frame = {
  cues: [0, 1],
  marks: [
    [0, 1],
    [1, 0],
  ],
  pay: [1, 0],
  flash: null,
  blocked: null,
}
function go(s, opts = {}, r = high) {
  return step(s, { ...frame, ...opts }, 'A', 0, r)
}
test('matched intake, identical tail, opposite concrete questions, common prediction capability', () => {
  const a = start(experience(8, 0)),
    b = start(experience(8, 1))
  assert.deepEqual(a.book.slice(-8), b.book.slice(-8))
  assert.deepEqual(
    a.memory.map(stats).map((x) => x.paid),
    [0.5, 0.5],
  )
  assert.deepEqual(
    b.memory.map(stats).map((x) => x.paid),
    [0.5, 0.5],
  )
  assert.equal(stats(a.memory[0]).link, 0.5)
  assert.equal(stats(b.memory[0]).link, 0)
  const q = (s, m, r) => propose(view(s, frame), m, 0, r, 0.1)
  assert.equal(q(a, 'D', 0.5).z, 0)
  assert.equal(q(b, 'D', 0.5).z, 1)
  assert.equal(q(a, 'D', 0.99).z, 1)
  assert.equal(q(a, 'A', 0.5).guess, q(a, 'D', 0.5).guess)
  const richer = start([
    [0, 0, 0, 1],
    [0, 0, 1, 1],
    [1, 0, 1, 0],
    [1, 0, 0, 0],
  ])
  assert.equal(q(richer, 'C', 0.7).z, 0)
  assert.equal(q(richer, 'B', 0.7).z, 1)
})
test('changing unobserved results cannot change a prepared question or leak through view', () => {
  const a = start([]),
    b = start([])
  const surprise = {
    marks: [
      [1, 0],
      [0, 1],
    ],
    pay: [0, 1],
  }
  assert.deepEqual(view(a, frame), view(b, { ...frame, ...surprise }))
  assert.deepEqual(go(a), go(b, surprise))
  assert.notDeepEqual(go(a), go(b, surprise))
  assert.equal(a.book.length, 1)
  assert.equal(b.book.length, 1)
})
test('absence of goal, recovery, voluntary abandonment, blocked pause, timeout and resumption', () => {
  const s = start([])
  person(s.eco, 'solo').energy = 0
  assert.equal(go(s)[0], 'rest')
  assert.equal(person(s.eco, 'solo').energy, 2)
  assert.equal(go(s, {}, [1, 1, 0, 0.99, 0, 0])[0], 'roam')
  assert.equal(s.goal, null)
  assert.equal(go(s)[0], 'prep')
  assert.equal(go(s, { blocked: 0 })[0], 'pause')
  assert.equal(go(s)[9], 1)
  assert.equal(go(s)[0], 'rest')
  assert.equal(go(s, {}, [1, 1, 0, 0])[0], 'rest')
  assert.equal(s.goal, null)
  go(s)
  assert.equal(go(s, {}, [1, 0])[0], 'drop')
  go(s)
  for (let i = 1; i <= 4; i++) assert.equal(go(s, { blocked: 0 })[10], Number(i === 4))
  assert.equal(s.goal, null)
  assert.equal(go(s, { blocked: 0 })[1], 1)
})
test('interrupting for an outside window requires a paid re-preparation', () => {
  const s = start([])
  const frames = [frame, { ...frame, flash: 1 }, frame, frame]
  const rows = frames.map((f) => go(s, f, [0, ...high.slice(1)]))
  const n = count(rows, frames)
  assert.deepEqual(
    rows.map((r) => r[0]),
    ['prep', 'catch', 'redo', 'read'],
  )
  assert.equal(n.outsideCaught, 1)
  assert.equal(n.spent, 4)
  assert.equal(n.read, 1)
  assert.equal(n.novel, 1)
  assert.equal(person(s.eco, 'solo').energy, 6)
})
test('notebooks, rebuilds and state transplants have distinct semantics and no aliasing', () => {
  const a = start(experience(9, 0)),
    b = start(experience(9, 1))
  go(a)
  go(a)
  go(a)
  const raw = intervene(a, b, 'raw'),
    recomputed = intervene(a, b, 'replace')
  assert.deepEqual(raw.memory, a.memory)
  assert.deepEqual(raw.book, recomputed.book)
  assert.equal(raw.goal, null)
  assert.deepEqual(raw.book.slice(24), a.book.slice(24))
  assert.notDeepEqual(recomputed.memory, a.memory)
  const state = intervene(a, b, 'state')
  assert.deepEqual(state.book, a.book)
  assert.deepEqual(state.memory, b.memory)
  assert.notDeepEqual(state.memory, recomputed.memory)
  state.memory[0].pop()
  assert.equal(b.memory[0].length, 12)
  assert.deepEqual(intervene(a, b, 'same'), intervene(a, b, 'rebuild'))
})
test('fixture outside study seeds, deterministic, independent scoring checks and no denominator fabrication', () => {
  const p = pair(9)
  assert.deepEqual(pair(9), p)
  assert.equal(schedule(9, 'transfer').filter((f) => f.blocked !== null).length, 8)
  const report = analyse([p])
  assert.equal(report.groups.C.free.h.mean, 0)
  assert.equal(report.groups.A.quiet.sums.opportunities, 0)
  const t = p.traces.D[0].reverse.find((r) => r[0] === 'read')
  t[5] = 1 - t[5]
  assert.throws(() => analyse([p]))
})
