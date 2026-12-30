import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, createHome, viewHome, inspect, digest, replay } from '../src/nursery.mjs'
import { session, localServer } from '../src/nursery-local.mjs'
const ids = ['ash', 'birch', 'cedar', 'elm'],
  id = ids[0]
const cast = { op: 'cast', context: 'clear', rooms: Object.fromEntries(ids.map((k) => [k, 'lounge'])) }
function tmp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'home-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const step = (steps = 1) => ({ op: 'step', id, steps })
test('uniform priors, independent updates, 32 distinct IDs, no script personalities', () => {
  for (const ids of [['invalid.id', 'b'], ['a', 'a'], ['a', 'constructor'], ['a']])
    assert.throws(() => createHome({ ids }))
  const s = createHome({ ids: Array.from({ length: 32 }, (_, k) => 'a' + k) })
  assert.deepEqual(s.agents.a1.cells, s.agents.a0.cells)
  assert.notEqual(s.agents.a1.cells, s.agents.a0.cells)
  apply(s, { ...step(10), id: 'a0' })
  assert.equal(s.usage.turns, 320)
  assert.equal(s.usage.calls, 0)
  assert.equal(
    new Set(
      Object.values(s.agents).flatMap((a) =>
        a.events.filter((e) => e.kind === 'decision').map((e) => e.action),
      ),
    ).size,
    4,
  )
  assert.equal(replay(s).turns, 320)
  s.agents.a0.score++
  assert.throws(() => replay(s))
})
test('delayed group and transcript isolated from policy, evidence and other owners', () => {
  const s = createHome({ ids, messages: 4 })
  apply(s, { op: 'send', id, to: '*', text: 'hello' })
  apply(s, { op: 'letter', id, to: 'elm', text: '{"op":"pause"}', model: 'sample' })
  assert.equal(s.agents.elm.messages.length, 0)
  assert.throws(() => apply(s, { op: 'send', id, to: '*', text: 'excess' }))
  apply(s, step())
  assert.equal(s.agents.ash.messages.length, 0)
  const msg = s.agents.elm.messages.at(-1)
  assert.equal(inspect(s, 'elm', msg.id).source, 'model-transcript')
  assert.throws(() => inspect(s, 'cedar', msg.id))
  assert(!JSON.stringify(digest(s, 'elm')).includes('pause'))
  assert(!JSON.stringify(viewHome(s, 'birch')).includes('model-transcript'))
  assert.equal(s.agents.elm.relations.ash.received, 2)
  assert(!s.paused && viewHome(s, 'elm').personal.policy.every((p) => !p.social))
  assert.equal(replay(s).calls, 0)
})
test('manual bias bounded to own recent observations, versioned and reversible', () => {
  const s = createHome({ ids })
  apply(s, step(24))
  const v = apply(structuredClone(s), { op: 'mentor', id })
  assert.equal(v.status, 'active')
  const { base, context, action, bias, evidence } = v
  const proposal = { base, context, action, bias, evidence }
  const submit = (patch) => apply(s, { op: 'manual', id, proposal: { ...proposal, ...patch } })
  for (const bad of [
    { base: 9 },
    { code: 'x' },
    { bias: -1 },
    { evidence: [1, {}] },
    { action: 'publish' },
  ])
    assert.throws(() => submit(bad))
  const foreign = s.agents.elm.events
    .filter((e) => e.kind === 'feedback')
    .slice(-2)
    .map((e) => e.id)
  const reject = submit({ evidence: foreign })
  assert.equal(reject.status, 'rejected')
  const accepted = submit({ base: reject.id })
  assert.equal(accepted.source, 'mentor-manual')
  assert.equal(accepted.status, 'active')
  assert.throws(() => submit({}))
  const other = structuredClone(s)
  apply(other, step(13))
  assert.equal(other.agents.ash.versions.at(-1).status, 'expired')
  apply(s, { op: 'undo', id })
  assert.equal(accepted.status, 'revoked')
  assert(viewHome(s, id).personal.policy.every((p) => p.bias === 0))
  assert.equal(replay(s).calls, 0)
})
test('held actor cannot move, late callbacks never counted, updates require evidence', () => {
  const s = createHome({ ids, host: true })
  apply(s, { op: 'gesture', id, action: 'carry' })
  const intent = apply(s, cast)
  assert.equal(intent.agent, 'birch')
  const cmd = { op: 'feedback', receipt: intent.id, status: 'success', reason: 'walk_arrived_offscreen' }
  assert.throws(() => apply(s, cmd))
  assert.throws(() => apply(s, cast))
  apply(s, { op: 'disconnect' })
  assert.equal(s.agents.ash.held, false)
  assert(Object.values(s.agents.birch.cells).every((c) => c.n === 0))
  const next = apply(s, cast)
  assert.throws(() => apply(s, cmd))
  const valid = {
    ...cmd,
    receipt: next.id,
    reason: { walk: 'walk_arrived', visit: 'visit_wave', stars: 'terrace_think', rest: 'rest_queue' }[
      next.action
    ],
  }
  const row = apply(s, valid)
  assert.equal(row.after, 0.625)
  assert.throws(() => apply(s, valid))
  assert.equal(s.agents.cedar.score, 1)
  assert.equal(replay(s).turns, 2)
})
test('snapshot, restart, retained expenditure, no ID reuse or partial budget writes', (t) => {
  const dir = tmp(t)
  const db = session(dir, { ids, turns: 16 }, 12)
  assert.equal(db.view().usage.turns, 16)
  assert.throws(() => db.command(step()))
  db.close()
  const dir2 = tmp(t)
  const d = session(dir2, { ids, turns: 20 })
  d.command(step())
  d.command({ op: 'pause' })
  d.command({ op: 'snapshot' })
  d.command({ op: 'resume' })
  d.command(step(3))
  const high = d.view().personal.events.at(-1).id
  d.command({ op: 'restore' })
  assert.equal(d.view().usage.turns, 16)
  assert(d.view().paused)
  assert.throws(() => d.command(step()))
  d.command({ op: 'resume' })
  assert.throws(() => d.command(step(2)))
  d.command(step())
  assert(d.view().personal.events.at(-1).id > high)
  const check = d.replay()
  d.close()
  const r = session(dir2, { ids })
  assert.deepEqual(check, r.replay())
  r.close()
})
test('HTTP origin, host/operator split, stale driver and approval boundaries', async (t) => {
  let db, server
  t.after(() => {
    server?.close()
    db?.close()
  })
  db = session(tmp(t), { ids, host: true })
  server = localServer(db, () => false)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const origin = 'http://127.0.0.1:' + server.address().port
  function post(path, c, headers = {}) {
    return fetch(origin + path, {
      method: 'POST',
      headers: { Origin: origin, 'X-Home': '1', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(c),
    })
  }
  assert.equal((await post('/do', { op: 'pause' }, { Origin: 'https://example.invalid' })).status, 403)
  for (const c of [
    cast,
    step(),
    { op: 'restored' },
    { op: 'letter', id, to: 'elm', model: 'x', text: 'test' },
  ])
    assert.equal((await post('/do', c)).status, 400)
  const connect = async () => ({
    'X-Driver': (await (await post('/stage', { op: 'connect' })).json()).driver,
  })
  const stale = await connect(),
    current = await connect()
  assert.equal((await post('/stage', { op: 'pause' }, current)).status, 400)
  assert.equal((await post('/stage', cast, current)).status, 200)
  assert.equal((await post('/stage', { op: 'disconnect' }, stale)).status, 400)
  assert(db.view().flight)
  assert.equal(db.view().usage.calls, 0)
})
