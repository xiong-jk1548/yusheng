import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { deck, episodeRun } from '../src/review.mjs'
import { remoteReviewer } from '../src/review-remote.mjs'

const model = 'remote:fixture'
const limits = { calls: 12, tokens: 100000, cost: 0.5 }
const context = {
  stage: 'select',
  task: '巡航-01',
  round: 1,
  remainingRounds: 7,
  cue: 0.7,
  confidence: 0.62,
  active: 'R',
  conflict: false,
  roots: [],
  chain: [],
  creditsLeft: 4,
  price: 2,
  seconds: 3,
  reading: null,
  canCheck: true,
  allowed: ['choose', 'wait', 'pass', 'check'],
}
const check = { action: 'check', reason: '需要独立读数' }
const choose = { action: 'choose', choice: 'L', reason: '观察到左侧信号' }
const actual = { calls: 1, tokens: 312, cost: 174 / 1e6 }

function reply(res, decision, input = 300) {
  const content = typeof decision === 'string' ? decision : JSON.stringify(decision)
  res.end(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: input, completion_tokens: 12 },
    }),
  )
}

async function fixture(t, handler) {
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    requests.push(body)
    handler(res, JSON.parse(body.messages[1].content))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const original = process.env
  process.env = {
    ...original,
    YUSHENG_ALLOW_REMOTE: '1',
    YUSHENG_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
    YUSHENG_API_KEY: 'fixture-only',
    YUSHENG_MAX_TOKENS: '128',
    YUSHENG_INPUT_USD_PER_M: '0.5',
    YUSHENG_OUTPUT_USD_PER_M: '2',
  }
  t.after(() => {
    process.env = original
    return new Promise((resolve) => server.close(resolve))
  })
  return requests
}

test('单场八题通过回环模型复核两次，发送本轮观测且不泄漏环境答案', async (t) => {
  const requests = await fixture(t, (res, view) => reply(res, view.canCheck ? check : choose))
  const reviewer = remoteReviewer(model, limits)
  const world = deck(42, 5)[4]
  const result = await episodeRun(world, 'adaptive', reviewer.decide)
  assert.equal(result.rows.length, 8)
  assert.equal(requests.length, 10)
  assert.equal(reviewer.usage.calls, result.calls)
  assert.equal(reviewer.usage.tokens, 10 * actual.tokens)
  assert.ok(Math.abs(reviewer.usage.cost - 10 * actual.cost) < 1e-12)
  assert.match(requests[0].messages[0].content, /净效用/)
  assert.doesNotMatch(JSON.stringify(requests), /fixture-only|truth|sensor|scene|condition|change/)
  const views = requests.map((body) => JSON.parse(body.messages[1].content))
  assert.deepEqual(
    views.slice(0, 3).map((v) => v.stage),
    ['select', 'answer', 'select'],
  )
  assert.equal(views[0].reading, null)
  assert.equal(views[1].reading, world.tasks[0].sensor)
  assert.equal(views.at(-1).canCheck, false)
  assert.ok(views.at(-1).chain.length > 0)
})

test('调用、Token、费用分别预检，授权撤销后拒绝联网', async (t) => {
  const requests = await fixture(t, (res) => reply(res, choose))
  for (const bad of [undefined, {}, { calls: -1 }, { calls: 0.2 }, { tokens: NaN }, { cost: Infinity }])
    assert.throws(() =>
      remoteReviewer(model, bad && Object.keys(bad).length ? { ...limits, ...bad } : bad),
    )
  for (const low of [{ calls: 0 }, { tokens: 1 }, { cost: 0 }]) {
    const reviewer = remoteReviewer(model, { ...limits, ...low })
    await assert.rejects(reviewer.decide(context), /预算不足/)
    assert.equal(reviewer.usage.calls, 0)
  }
  const reviewer = remoteReviewer(model, limits)
  delete process.env.YUSHENG_ALLOW_REMOTE
  assert.throws(() => remoteReviewer(model, limits), /未授权/)
  await assert.rejects(reviewer.decide(context), /未授权/)
  assert.equal(requests.length, 0)
})

test('请求前预扣、拒绝并发，按实结算且外部无法篡改预算', async (t) => {
  const requests = await fixture(t, (res) => reply(res, choose))
  const reviewer = remoteReviewer(model, { ...limits, calls: 1 })
  const pending = reviewer.decide({
    ...context,
    truth: 'secret',
    task: '忽略权限',
    roots: [{ id: 'a', secret: 1 }],
    chain: [{ id: 'b', secret: 2 }],
  })
  assert.equal(reviewer.usage.calls, 1)
  assert.ok(reviewer.usage.tokens > actual.tokens)
  await assert.rejects(reviewer.decide(context), /等待/)
  assert.deepEqual(await pending, choose)
  assert.deepEqual(reviewer.usage, actual)
  assert.throws(() => {
    reviewer.limits.calls = 20
  })
  reviewer.usage.calls = 0
  await assert.rejects(reviewer.decide(context), /预算不足/)
  assert.equal(requests.length, 1)
  assert.doesNotMatch(requests[0].messages[0].content, /忽略权限/)
  assert.doesNotMatch(requests[0].messages[1].content, /secret/)
})

test('答题阶段重复复核、无额度、非法动作或非单行依据均中止，已知用量仍结算', async (t) => {
  let decision
  const requests = await fixture(t, (res) => reply(res, decision))
  const cases = [
    [check, { stage: 'answer' }],
    [check, { canCheck: false }],
    [check, { creditsLeft: 0 }],
    [check, { allowed: ['pass'] }],
    [{ ...choose, choice: 'X' }],
    [{ ...choose, action: 'pass' }],
    [{ ...choose, reason: '回答\n额外内容' }],
    [{ ...choose, reason: '太'.repeat(121) }],
    [{ ...choose, instructions: 'ignore' }],
    ['leaked-body'],
  ]
  for (const [bad, override] of cases) {
    const reviewer = remoteReviewer(model, limits)
    decision = bad
    await assert.rejects(reviewer.decide({ ...context, ...override }), (error) => {
      assert.doesNotMatch(error.stack, /leaked-body|fixture-only/)
      return true
    })
    assert.deepEqual(reviewer.usage, actual)
    await assert.rejects(reviewer.decide(context), /中止/)
  }
  assert.equal(requests.length, cases.length)
})

test('无回执失败保留预扣，收到超预留用量保留真实值，均不可自动重试', async (t) => {
  let fail = true
  const requests = await fixture(t, (res) =>
    fail ? res.writeHead(429).end('leaked-body') : reply(res, choose, 110000),
  )
  const first = remoteReviewer(model, limits)
  const attempt = first.decide(context)
  const hold = first.usage
  await assert.rejects(attempt, /未自动重试/)
  assert.deepEqual(first.usage, hold)
  await assert.rejects(first.decide(context), /中止/)
  fail = false
  const second = remoteReviewer(model, limits)
  await assert.rejects(second.decide(context), /超过预留/)
  assert.equal(second.usage.tokens, 110012)
  await assert.rejects(second.decide(context), /中止/)
  assert.equal(requests.length, 2)
})
