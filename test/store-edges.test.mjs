import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, linkSync } from 'node:fs'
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

const cli = (dir, ...args) =>
  spawnSync(process.execPath, ['cli.mjs', ...args, '--dir', dir], { encoding: 'utf8', timeout: 5000 })
test(
  'CLI rejects live and wrong owners, recovers SIGKILL without touching state or recharging',
  { timeout: 20000 },
  async (t) => {
    const { dir, store, lock } = setup(t)
    store.close()
    const child = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      `
    import { openStore } from './src/store.mjs'
    import { create } from './src/engine.mjs'
    const store = openStore(process.argv[1])
    const s = create()
    s.pending = {agent:'a',event:1,hold:{tokens:12,cost:0}}
    s.usage = {calls:1,tokens:12,cost:0}
    store.save(s)
    console.log('ready')
    setInterval(()=>{},1000)
  `,
      dir,
    ])
    const exit = once(child, 'exit')
    try {
      await Promise.race([
        once(child.stdout, 'data'),
        exit.then(() => {
          throw Error('early exit')
        }),
      ])
      const pid = String(child.pid)
      const file = join(dir, 'state.json')
      const before = readFileSync(file)
      assert.match(cli(dir, 'recover-lock', '--pid', pid).stderr, /仍在运行/)
      child.kill('SIGKILL')
      await exit
      assert.equal(cli(dir, 'status').status, 1)
      assert.equal(cli(dir, 'recover-lock', '--pid', String(process.pid)).status, 1)
      assert.ok(existsSync(lock))
      assert.equal(cli(dir, 'recover-lock', '--pid', pid).status, 0)
      assert.deepEqual(readFileSync(file), before)
      for (let i = 0; i < 2; i++) assert.equal(cli(dir, 'status').status, 0)
      const s = JSON.parse(readFileSync(file))
      assert.equal(s.paused, true)
      assert.deepEqual(s.usage, { calls: 1, ...hold })
      assert.equal(s.logs.filter((x) => x.kind === 'interrupted').length, 1)
      const successor = openStore(dir)
      try {
        assert.equal(cli(dir, 'recover-lock', '--pid', pid).status, 1)
        successor.save(s)
      } finally {
        successor.close()
      }
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    }
  },
)
test('guard contention and unverified lock files fail closed', (t) => {
  const { dir, store, lock } = setup(t)
  const guard = join(dir, 'writer.recover.lock')
  linkSync(lock, guard)
  assert.equal(cli(dir, 'recover-lock', '--pid', String(process.pid)).status, 1)
  assert.ok(existsSync(guard))
  unlinkSync(guard)
  store.close()
  for (const content of ['', '2147483647', '{}']) {
    writeFileSync(lock, content)
    assert.equal(cli(dir, 'recover-lock', '--pid', '2147483647').status, 1)
    assert.equal(readFileSync(lock, 'utf8'), content)
    assert.ok(!existsSync(guard))
  }
})
