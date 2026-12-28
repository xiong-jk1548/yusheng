import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { openStore } from '../src/store.mjs'
import { create } from '../src/engine.mjs'
import { lab } from '../src/server.mjs'
import { populate } from '../src/scenario.mjs'

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ys-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const cli = (dir, ...args) =>
  JSON.parse(execFileSync(process.execPath, ['cli.mjs', '--dir', dir, ...args]))
test('真实 CLI 跨进程重启，恢复目标、关系、策略与快照，预算不退款', (t) => {
  const dir = directory(t)
  const read = () => JSON.parse(readFileSync(join(dir, 'state.json')))
  cli(dir, 'run', '--steps', '10')
  cli(dir, 'pause')
  const before = read()
  assert.ok(before.queue.some((e) => e.type === 'goal'))
  assert.ok(before.agents.b.relations.a)
  assert.deepEqual(cli(dir, 'status').agents, before.agents)
  cli(dir, 'snapshot')
  cli(dir, 'resume')
  cli(dir, 'switch', '--agent', 'b', '--model', 'mock-r')
  cli(dir, 'run', '--steps', '1')
  assert.equal(read().logs.findLast((x) => x.kind === 'wake').trigger, 'goal')
  const restored = cli(dir, 'restore')
  assert.deepEqual(restored.agents, before.agents)
  assert.ok(restored.paused)
  assert.equal(restored.usage.calls, 11)
  assert.deepEqual(read().queue, before.queue)
  assert.ok(readdirSync(dir).some((file) => file.startsWith('archive-')))
})
test('同目录单写者，未决调用在重启后保守扣费并暂停', (t) => {
  const dir = directory(t)
  const first = openStore(dir)
  assert.throws(() => openStore(dir), /lock/)
  const s = create()
  s.pending = { event: 1, agent: 'a', hold: { tokens: 64, cost: 0 } }
  s.usage = { calls: 1, tokens: 64, cost: 0 }
  first.save(s)
  first.close()
  const checked = cli(dir, 'status')
  assert.ok(checked.paused)
  assert.equal(checked.usage.tokens, 64)
})
test('CLI 消融试卷与基线相同', (t) => {
  const dir = directory(t)
  const state = cli(dir, 'run', '--protocol', 'ablation', '--steps', '100', '--mode', 'D')
  assert.equal(state.remaining, 0)
  assert.deepEqual(state.score, JSON.parse(readFileSync('results/baseline.json')).ablation.D)
})
test('CLI 真实入口对回环 HTTP 替身单步执行，密钥不落盘', async (t) => {
  const dir = directory(t)
  let calls = 0
  const server = createServer((req, res) => {
    calls++
    req.resume()
    res.end(
      JSON.stringify({
        usage: { prompt_tokens: 25, completion_tokens: 9 },
        choices: [{ message: { content: '{"action":"act","choice":"R"}' } }],
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const env = {
    ...process.env,
    YUSHENG_ALLOW_REMOTE: '1',
    YUSHENG_API_KEY: 'only-test',
    YUSHENG_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
    YUSHENG_INPUT_USD_PER_M: '0',
    YUSHENG_OUTPUT_USD_PER_M: '0',
    YUSHENG_MAX_TOKENS: '128',
  }
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      'cli.mjs',
      'run',
      '--dir',
      dir,
      '--steps',
      '1',
      '--model',
      'remote:fixture',
      '--calls',
      '2',
      '--tokens',
      '20000',
      '--cost',
      '0.5',
    ],
    { env },
  )
  assert.equal(calls, 1)
  assert.equal(JSON.parse(stdout).usage.tokens, 34)
  assert.doesNotMatch(readFileSync(join(dir, 'state.json'), 'utf8'), /only-test/)
})
test('观察页只允许本机同源操作，隐藏队列答案，没有发布路由', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-lab-'))
  const store = openStore(dir)
  const s = create()
  populate(s)
  const server = lab(s, store)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const get = (path, config) => fetch('http://127.0.0.1:' + server.address().port + path, config)
  const post = (path, headers) => get(path, { method: 'POST', headers })
  assert.match(await (await get('/')).text(), /余生/)
  assert.equal((await get('/state').then((r) => r.json())).queue[0].answer, undefined)
  assert.equal((await post('/step')).status, 403)
  assert.equal((await post('/step', { 'X-Lab': '1', Origin: 'https://example.invalid' })).status, 403)
  assert.equal((await post('/step', { 'X-Lab': '1' })).status, 200)
  assert.equal((await post('/publish', { 'X-Lab': '1' })).status, 404)
  assert.equal((await get('/state.json')).status, 404)
  assert.equal(s.usage.calls, 1)
})
