import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readdirSync,
  existsSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/store.mjs'
import { create, step } from '../src/engine.mjs'
import { populate } from '../src/scenario.mjs'

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ys-edge-'))

  const store = openStore(dir)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { dir, store, lock: join(dir, 'writer.lock') }
}
test('close twice cannot unlink a subsequent writer', (t) => {
  const { dir, store } = setup(t)
  store.close()
  store.close()
  const other = openStore(dir)
  t.after(other.close)
  store.close()
  assert.throws(() => openStore(dir), /lock/)
  assert.throws(() => store.save(create()))
})
test('replaced lock of same PID belongs to the new handle', (t) => {
  const { dir, store, lock } = setup(t)
  unlinkSync(lock)
  const other = openStore(dir)
  t.after(other.close)
  store.close()
  assert.ok(existsSync(lock))
})
test('rename failure propagates and leaves no private temporary state', (t) => {
  const { dir, store } = setup(t)
  mkdirSync(join(dir, 'state.json'))
  assert.throws(() => store.save(create()))
  assert.equal(
    readdirSync(dir).some((x) => x.endsWith('.tmp')),
    false,
  )
})
const hold = { tokens: 12, cost: 0 }
const run = (s, decide, save) =>
  step(s, { resolve: () => ({ name: 'fixture', reserve: () => hold, decide }), save })
test('pending call blocks restoration before archiving, settled restore preserves billing', async (t) => {
  const { dir, store } = setup(t)
  const s = create()
  populate(s, 1)
  store.snapshot(s)
  let finish
  const work = run(
    s,
    () =>
      new Promise((r) => {
        finish = r
      }),
    store.save,
  )
  try {
    assert.ok(s.pending)
    assert.throws(() => store.restore(s), /尚未结束/)
    assert.equal(
      readdirSync(dir).some((n) => n.startsWith('archive-')),
      false,
    )
  } finally {
    finish({ ...hold, decision: { action: 'end' } })
    await work
  }
  assert.equal(store.restore(s).usage.calls, 1)
  writeFileSync(join(dir, 'snapshot.json'), JSON.stringify({ ...s, pending: {} }))
  assert.throws(() => store.restore(s), /尚未结束/)
})
test('only fixed stages survive private adapter failures', async () => {
  const secret = 'private-fixture-message'
  for (const [stage, decide] of [
    [
      'model',
      () => {
        throw Error(secret)
      },
    ],
    ['usage', () => ({ tokens: -1, cost: 0, detail: secret })],
    ['decision', () => ({ tokens: 5, cost: 0, decision: { action: secret } })],
  ]) {
    const s = create()
    populate(s, 1)
    await run(s, decide)
    const row = s.logs.find((e) => e.kind === 'error')
    assert.equal(row.stage, stage)
    assert.equal(s.usage.tokens, stage === 'decision' ? 5 : 12)
    assert.equal(s.paused, true)
    assert.ok(!s.pending)
    assert.ok(!JSON.stringify(s).includes(secret))
  }
})

test('a fresh writer can recover an interruption and restore without refund or resending', (t) => {
  const { store, dir } = setup(t)
  const s = create()
  store.snapshot(s)
  s.pending = { agent: 'a', event: 1, hold }
  s.usage = { calls: 1, ...hold }
  store.save(s)
  store.close()
  const restart = openStore(dir)
  try {
    const loaded = restart.load()
    assert.equal(loaded.paused, true)
    assert.equal(loaded.pending, undefined)
    assert.equal(restart.load().logs.filter((x) => x.kind === 'interrupted').length, 1)
    assert.deepEqual(restart.restore(loaded).usage, s.usage)
  } finally {
    restart.close()
  }
})
