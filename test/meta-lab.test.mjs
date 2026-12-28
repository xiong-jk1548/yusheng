import { once } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { lab } from '../src/server.mjs'

test('策略审计页只重放已登记合成历史，证据不含标签，不接受写入', async (t) => {
  const server = lab({}, {}).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const get = (path, method = 'GET') =>
    fetch('http://127.0.0.1:' + server.address().port + path, { method })
  const report = await (await get('/meta')).json()
  assert.equal(report.cases.length, 36)
  const example = report.cases[0]
  const trace = await (await get('/meta/' + example.seed + '/' + example.history)).json()
  assert.equal(trace.traceHash, example.traceHash)
  assert.equal(trace.tests.length, 28)
  assert.ok(trace.receipts.every((r) => !('truth' in r) && !('sensor' in r)))
  assert.equal((await get('/meta/9999/rumor')).status, 400)
  assert.equal((await get('/meta/2201/private')).status, 404)
  assert.equal((await get('/meta', 'POST')).status, 404)
  assert.equal((await (await get('/escape')).json()).cells.length, 4)
})
