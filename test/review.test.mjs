import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  deck,
  arms,
  episodeRun,
  policy,
  notebook,
  observe,
  assess,
  retire,
  restore,
  relay,
} from '../src/review.mjs'
import { measure, study } from '../src/review-study.mjs'

test('相同种子锁定题目、信号和潜在读数，四臂共享考题及硬上限', async () => {
  const worlds = deck()
  assert.deepEqual(worlds, deck(42))
  assert.notDeepEqual(worlds, deck(43))
  assert.equal(new Set(worlds.flatMap((w) => w.tasks.map((x) => x.task))).size, 480)
  for (const w of worlds)
    for (const arm of arms) {
      const s = await episodeRun(w, arm)
      assert.deepEqual(
        s.rows.map((r) => [r.task, r.cue, r.truth]),
        w.tasks.map((t) => [t.task, t.cue, t.truth]),
      )
      const checked = s.rows.filter((r) => r.reading)
      assert.ok(checked.length <= 2 && s.calls <= 10)
      assert.equal(s.rows.at(-1).afterTime, 8 + 3 * checked.length)
      for (const r of checked) assert.equal(r.reading, w.tasks[r.round - 1].sensor)
      if (arm === 'fixed')
        assert.deepEqual(
          checked.map((r) => r.round),
          [4, 8],
        )
      if (arm === 'never') assert.equal(checked.length, 0)
    }
})
test('翻转全部隐藏答案不会改变决策输入、复核和行为，评分相反', async () => {
  const w = deck()[5]
  const changed = structuredClone(w)
  for (const t of changed.tasks) t.truth = t.truth === 'L' ? 'R' : 'L'
  const a = [],
    b = []
  const record = (arr) => (c) => {
    arr.push(c)
    return policy(c)
  }
  const x = await episodeRun(w, 'adaptive', record(a))
  const y = await episodeRun(changed, 'adaptive', record(b))
  assert.deepEqual(a, b)
  assert.ok(x.rows.every((r, i) => r.correct !== y.rows[i].correct))
  assert.doesNotMatch(JSON.stringify(a), /"(truth|sensor|scene|episode|correct|change|seed|answerKey)":/)
  assert.ok(a.filter((c) => c.stage === 'select').every((c) => c.reading === null))
})
test('检查并修正、漏纠、虚警和不采信同源冲突都能发生', async () => {
  const worlds = deck()
  const success = await episodeRun(worlds[5])
  const row = success.rows[3]
  assert.ok(row.beforeConfidence > 0.9)
  assert.deepEqual(
    [row.prior, row.action, row.reading, row.retired, row.active],
    ['R', 'check', 'L', 'R', 'L'],
  )
  assert.ok(success.rows.slice(4).every((r) => r.choice === 'L' && !r.reading))
  assert.equal(row.conflict, true)
  assert.ok(row.roots[0].weight < success.rows[2].roots[0].weight / 5)
  const fail = await episodeRun(worlds[0])
  assert.equal(fail.rows[2].correct, false)
  assert.equal(fail.rows[2].reading, fail.rows[2].prior)
  assert.equal(measure([fail]).delay, 6)
  assert.ok((await episodeRun(worlds[3])).rows.some((r) => r.reading === r.prior))
  const echo = await episodeRun(worlds[4])
  assert.ok(echo.rows.some((r) => r.conflict && !r.reading && r.correct))
  assert.ok((await episodeRun(worlds[4], 'naive')).rows.some((r) => r.conflict && !r.correct))
})
test('转述必须沿上游传播，重复同一根不增强证据，新根才算独立', () => {
  const b = notebook('港口')
  const id = observe(b, 0, 'rumor', 'L')
  const m = relay(b, 'b', 'a', id)
  const old = assess(b, 1)[0]
  assert.throws(() => relay(b, 'c', 'a', m))
  assert.throws(() => relay(b, 'b', 'a', 'unknown'))
  relay(b, 'c', 'a', relay(b, 'a', 'c', m))
  assert.deepEqual(assess(b, 1)[0], old)
  assert.ok(assess(b, 1, true)[0].weight > old.weight)
  assert.ok(b.chain.every((x) => x.root === id))
  observe(b, 1, 'probe', 'R')
  assert.equal(assess(b, 1).length, 2)
  assert.equal(b.active, 'R')
})
test('冲突可悬置，观测可解冲突。撤销与恢复不改写原记录，回放分支不污染主试验', async () => {
  const b = notebook('月台')
  observe(b, 0, 'calibration', 'L')
  assess(b, 0)
  observe(b, 1, 'calibration', 'R')
  assess(b, 1)
  assert.equal(b.active, null)
  assert.ok(b.conflict)
  observe(b, 2, 'probe', 'R')
  assess(b, 2)
  assert.equal(b.active, 'R')
  const original = JSON.stringify(b.roots)
  const v = b.versions.at(-1)
  retire(b, 3, ['operator'])
  assess(b, 4)
  assert.equal(b.active, null)
  restore(b, v.id, 5)
  assert.equal(b.active, 'R')
  assert.equal(JSON.stringify(b.roots), original)
  assert.throws(() => restore(b, 'V999', 6))
  const audit = await episodeRun(deck()[5], 'adaptive', undefined, undefined, true)
  assert.equal(audit.rows[5].action, 'wait')
  assert.equal(audit.rows[6].versions[0].action, 'restore')
  assert.equal(audit.rows[6].choice, 'L')
})
test('观察扣费后不能二次请求，等待和放弃不获得评分反馈', async () => {
  const world = deck()[2]
  await assert.rejects(
    episodeRun(world, 'adaptive', () => ({ action: 'check', reason: '重复' })),
    /非法/,
  )
  const s = await episodeRun(world, 'adaptive', (c) => ({
    action: c.canCheck ? 'check' : c.remainingRounds ? 'wait' : 'pass',
    reason: '测试',
  }))
  assert.equal(s.rows.at(-1).action, 'pass')
  assert.equal(s.rows.filter((r) => r.reading).length, 2)
  assert.equal(s.calls, 10)
  assert.equal(measure([s]).utility, -0.5)
})
test('四臂统计从原始轨迹独立核算，人工审核案例不参与评分', async () => {
  let total = 0
  const report = await study(42, (k, runs) => {
    total += runs.length
  })
  assert.equal(total, 240)
  assert.ok(report.examples.some((e) => e.title.includes('人工')))
  for (const m of Object.values(report.arms)) {
    assert.equal(m.total, 480)
    assert.equal(m.seconds, m.checks * 3)
    assert.equal(m.credits, m.checks * 2)
    assert.equal(m.utility, m.hits - m.checks / 4)
    assert.equal(
      m.hits,
      Object.values(m.byScene).reduce((n, x) => n + x.hits, 0),
    )
  }
})
test('live 真正 CLI 只连回环替身，记录完整与预算中断，拒绝重复使用目录', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'review-'))
  const views = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const c = JSON.parse(JSON.parse(body).messages[1].content)
    views.push(c)
    const d = c.canCheck
      ? { action: 'check', reason: '查验' }
      : { action: 'choose', choice: 'L', reason: '测量' }
    res.end(
      JSON.stringify({
        usage: { prompt_tokens: 8, completion_tokens: 3 },
        choices: [{ message: { content: JSON.stringify(d) } }],
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const env = {
    ...process.env,
    YUSHENG_ALLOW_REMOTE: '1',
    YUSHENG_API_KEY: 'test-key-only',
    YUSHENG_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
    YUSHENG_INPUT_USD_PER_M: '0',
    YUSHENG_OUTPUT_USD_PER_M: '0',
    YUSHENG_MAX_TOKENS: '128',
  }
  const cli = (name, calls) =>
    promisify(execFile)(
      process.execPath,
      [
        'review.mjs',
        'live',
        '--model',
        'remote:fixture',
        '--episode',
        '0',
        '--arm',
        'adaptive',
        '--dir',
        join(dir, name),
        '--calls',
        String(calls),
        '--tokens',
        '100000',
        '--cost',
        '0',
      ],
      { env },
    )
  const { stdout } = await cli('ok', 10)
  assert.equal(JSON.parse(stdout).usage.calls, 10)
  assert.doesNotMatch(JSON.stringify(views), /truth|correct|sensor|change|test-key-only/)
  assert.doesNotMatch(readFileSync(join(dir, 'ok/live.jsonl'), 'utf8'), /test-key-only/)
  await assert.rejects(cli('ok', 10), /EEXIST/)
  await assert.rejects(cli('partial', 1), /预算不足/)
  assert.equal(views.length, 11)
  const last = readFileSync(join(dir, 'partial/live.jsonl'), 'utf8').trim().split('\n').at(-1)
  assert.equal(JSON.parse(last).complete, false)
})
